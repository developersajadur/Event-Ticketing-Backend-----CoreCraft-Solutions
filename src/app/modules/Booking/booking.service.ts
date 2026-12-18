import {
  BookingStatus,
  DiscountType,
  EventStatus,
  Prisma,
  Role,
} from '@prisma/client';
import status from 'http-status';
import config from '../../config';
import AppError from '../../helpers/AppError';
import { scheduleBookingExpiry } from '../../jobs/expiry.queue';
import prisma from '../../shared/prisma';
import {
  assertPromoEligible,
  calculateDiscountCents,
} from '../Promo/promo.service';
import { ICreateBookingInput } from './booking.interface';

export function computePlatformSplit(retainedCents: number) {
  const platformFeeCents = Math.round(retainedCents * config.platform_fee_rate);
  const organizerNetCents = retainedCents - platformFeeCents;
  return { platformFeeCents, organizerNetCents };
}

type LockedTierRow = {
  id: string;
  event_id: string;
  price_cents: number;
  capacity: number;
  sold_count: number;
  reserved_count: number;
};

type LockedPromoRow = {
  id: string;
  code: string;
  event_id: string | null;
  discount_type: DiscountType;
  discount_value: number;
  max_uses: number;
  used_count: number;
  expires_at: Date | null;
  is_active: boolean;
};

type LockedBookingRow = {
  id: string;
  user_id: string;
  event_id: string;
  tier_id: string;
  promo_code_id: string | null;
  quantity: number;
  total_amount_cents: number;
  status: BookingStatus;
  expires_at: Date;
};

const bookingInclude = {
  event: {
    select: {
      id: true,
      title: true,
      venue: true,
      startsAt: true,
      status: true,
    },
  },
  tier: {
    select: {
      id: true,
      name: true,
      priceCents: true,
    },
  },
  promoCode: {
    select: {
      id: true,
      code: true,
      discountType: true,
      discountValue: true,
    },
  },
} satisfies Prisma.BookingInclude;

async function releasePendingHold(
  tx: Prisma.TransactionClient,
  booking: Pick<
    LockedBookingRow,
    'id' | 'tier_id' | 'promo_code_id' | 'quantity'
  >,
  targetStatus: 'EXPIRED' | 'CANCELLED',
) {
  const updated = await tx.booking.update({
    where: { id: booking.id },
    data: { status: targetStatus },
    include: bookingInclude,
  });

  await tx.ticketTier.update({
    where: { id: booking.tier_id },
    data: {
      reservedCount: { decrement: booking.quantity },
    },
  });

  if (booking.promo_code_id) {
    await tx.promoCode.updateMany({
      where: {
        id: booking.promo_code_id,
        usedCount: { gt: 0 },
      },
      data: {
        usedCount: { decrement: 1 },
      },
    });
  }

  return updated;
}

const createBooking = async (userId: string, payload: ICreateBookingInput) => {
  const booking = await prisma.$transaction(
    async (tx) => {
      // Lock Event row FOR SHARE first so createBooking serializes cleanly against cancelEvent (FOR UPDATE)
      const eventRows = await tx.$queryRaw<
        Array<{ id: string; status: EventStatus; starts_at: Date }>
      >`
        SELECT id, status, starts_at
        FROM events
        WHERE id = ${payload.eventId}
        FOR SHARE
      `;

      const event = eventRows[0];
      if (!event) {
        throw new AppError(status.NOT_FOUND, 'Event not found');
      }

      if (event.status !== EventStatus.PUBLISHED) {
        throw new AppError(
          status.CONFLICT,
          'Event is cancelled and no longer accepting bookings',
        );
      }

      if (event.starts_at.getTime() <= Date.now()) {
        throw new AppError(status.BAD_REQUEST, 'Event has already started');
      }

      // Deterministic lock order: TicketTier first, PromoCode second
      const tiers = await tx.$queryRaw<LockedTierRow[]>`
        SELECT id, event_id, price_cents, capacity, sold_count, reserved_count
        FROM ticket_tiers
        WHERE id = ${payload.tierId}
        FOR UPDATE
      `;

      const tier = tiers[0];
      if (!tier || tier.event_id !== payload.eventId) {
        throw new AppError(
          status.NOT_FOUND,
          'Ticket tier not found for this event',
        );
      }

      const available = tier.capacity - tier.sold_count - tier.reserved_count;
      if (available < payload.quantity) {
        throw new AppError(
          status.CONFLICT,
          `Only ${Math.max(0, available)} seat(s) remaining in this tier`,
        );
      }

      const subtotalCents = tier.price_cents * payload.quantity;
      let discountCents = 0;
      let promoCodeId: string | null = null;

      if (payload.promoCode) {
        const normalizedCode = payload.promoCode.trim().toUpperCase();
        const promos = await tx.$queryRaw<LockedPromoRow[]>`
          SELECT id, code, event_id, discount_type, discount_value, max_uses, used_count, expires_at, is_active
          FROM promo_codes
          WHERE code = ${normalizedCode}
          FOR UPDATE
        `;

        const promo = promos[0];
        if (!promo) {
          throw new AppError(status.NOT_FOUND, 'Promo code not found');
        }

        assertPromoEligible(
          {
            code: promo.code,
            eventId: promo.event_id,
            usedCount: promo.used_count,
            maxUses: promo.max_uses,
            expiresAt: promo.expires_at,
            isActive: promo.is_active,
          },
          payload.eventId,
        );

        discountCents = calculateDiscountCents(
          subtotalCents,
          promo.discount_type,
          promo.discount_value,
        );
        promoCodeId = promo.id;

        await tx.promoCode.update({
          where: { id: promo.id },
          data: { usedCount: { increment: 1 } },
        });
      }

      await tx.ticketTier.update({
        where: { id: tier.id },
        data: { reservedCount: { increment: payload.quantity } },
      });

      const expiresAt = new Date(
        Date.now() + config.reservation_ttl_minutes * 60 * 1000,
      );

      return tx.booking.create({
        data: {
          userId,
          eventId: payload.eventId,
          tierId: payload.tierId,
          promoCodeId,
          quantity: payload.quantity,
          unitPriceCents: tier.price_cents,
          subtotalCents,
          discountCents,
          totalAmountCents: subtotalCents - discountCents,
          status: BookingStatus.PENDING,
          expiresAt,
        },
        include: bookingInclude,
      });
    },
    { maxWait: 15000, timeout: 15000 },
  );

  if (config.node_env !== 'test') {
    const delayMs = config.reservation_ttl_minutes * 60 * 1000;
    await scheduleBookingExpiry(booking.id, delayMs).catch((err) => {
      console.error(
        `Failed to enqueue expiry job for booking ${booking.id}:`,
        err,
      );
    });
  }

  return booking;
};

const confirmBooking = async (
  bookingId: string,
  user: { id: string; role: Role },
) => {
  const result = await prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<LockedBookingRow[]>`
        SELECT id, user_id, event_id, tier_id, promo_code_id, quantity, total_amount_cents, status, expires_at
        FROM bookings
        WHERE id = ${bookingId}
        FOR UPDATE
      `;

      const locked = rows[0];
      if (!locked) {
        throw new AppError(status.NOT_FOUND, 'Booking not found');
      }

      if (locked.user_id !== user.id && user.role !== Role.ADMIN) {
        throw new AppError(
          status.FORBIDDEN,
          'You do not have permission to confirm this booking',
        );
      }

      if (locked.status === BookingStatus.CONFIRMED) {
        const existing = await tx.booking.findUniqueOrThrow({
          where: { id: bookingId },
          include: bookingInclude,
        });
        return { expired: false, booking: existing };
      }

      if (locked.status !== BookingStatus.PENDING) {
        throw new AppError(
          status.CONFLICT,
          `Cannot confirm booking with status ${locked.status}`,
        );
      }

      // Lazy expiry guard: persist EXPIRED state and free seats before returning 409
      if (locked.expires_at.getTime() <= Date.now()) {
        const expiredBooking = await releasePendingHold(
          tx,
          locked,
          BookingStatus.EXPIRED,
        );
        return { expired: true, booking: expiredBooking };
      }

      const event = await tx.event.findUniqueOrThrow({
        where: { id: locked.event_id },
        select: { status: true },
      });

      if (event.status !== EventStatus.PUBLISHED) {
        throw new AppError(
          status.CONFLICT,
          'Cannot confirm booking for a cancelled event',
        );
      }

      const { platformFeeCents, organizerNetCents } = computePlatformSplit(
        locked.total_amount_cents,
      );

      await tx.ticketTier.update({
        where: { id: locked.tier_id },
        data: {
          reservedCount: { decrement: locked.quantity },
          soldCount: { increment: locked.quantity },
        },
      });

      const confirmed = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.CONFIRMED,
          confirmedAt: new Date(),
          platformFeeCents,
          organizerNetCents,
        },
        include: bookingInclude,
      });

      return { expired: false, booking: confirmed };
    },
    { maxWait: 10000, timeout: 10000 },
  );

  if (result.expired) {
    throw new AppError(
      status.CONFLICT,
      'Reservation has expired; seats have been released',
    );
  }

  return result.booking;
};

const cancelPendingBooking = async (
  bookingId: string,
  user: { id: string; role: Role },
) => {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<LockedBookingRow[]>`
        SELECT id, user_id, event_id, tier_id, promo_code_id, quantity, total_amount_cents, status, expires_at
        FROM bookings
        WHERE id = ${bookingId}
        FOR UPDATE
      `;

      const locked = rows[0];
      if (!locked) {
        throw new AppError(status.NOT_FOUND, 'Booking not found');
      }

      if (locked.user_id !== user.id && user.role !== Role.ADMIN) {
        throw new AppError(
          status.FORBIDDEN,
          'You do not have permission to cancel this booking',
        );
      }

      if (locked.status === BookingStatus.CANCELLED) {
        return tx.booking.findUniqueOrThrow({
          where: { id: bookingId },
          include: bookingInclude,
        });
      }

      if (locked.status !== BookingStatus.PENDING) {
        throw new AppError(
          status.CONFLICT,
          `Only PENDING reservations can be cancelled (current status: ${locked.status})`,
        );
      }

      return releasePendingHold(tx, locked, BookingStatus.CANCELLED);
    },
    { maxWait: 10000, timeout: 10000 },
  );
};

const getMyBookings = async (userId: string) => {
  return prisma.booking.findMany({
    where: { userId },
    include: bookingInclude,
    orderBy: { createdAt: 'desc' },
  });
};

const refundBooking = async (
  bookingId: string,
  user: { id: string; role: Role },
  reason?: string,
) => {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<LockedBookingRow[]>`
        SELECT id, user_id, event_id, tier_id, promo_code_id, quantity, total_amount_cents, status, expires_at
        FROM bookings
        WHERE id = ${bookingId}
        FOR UPDATE
      `;

      const locked = rows[0];
      if (!locked) {
        throw new AppError(status.NOT_FOUND, 'Booking not found');
      }

      if (locked.user_id !== user.id && user.role !== Role.ADMIN) {
        throw new AppError(
          status.FORBIDDEN,
          'You do not have permission to refund this booking',
        );
      }

      if (locked.status === BookingStatus.REFUNDED) {
        throw new AppError(
          status.CONFLICT,
          'Booking has already been refunded',
        );
      }

      if (locked.status !== BookingStatus.CONFIRMED) {
        throw new AppError(
          status.BAD_REQUEST,
          `Only CONFIRMED bookings can be refunded (current status: ${locked.status})`,
        );
      }

      const event = await tx.event.findUniqueOrThrow({
        where: { id: locked.event_id },
        select: { startsAt: true },
      });

      const hoursUntilStart =
        (event.startsAt.getTime() - Date.now()) / (1000 * 60 * 60);

      if (hoursUntilStart < 24) {
        throw new AppError(
          status.BAD_REQUEST,
          'Self-service refunds are not allowed within 24 hours of event start',
        );
      }

      const refundedCents =
        hoursUntilStart > 48
          ? locked.total_amount_cents
          : Math.floor(locked.total_amount_cents * 0.5);

      const retainedCents = locked.total_amount_cents - refundedCents;
      const { platformFeeCents, organizerNetCents } =
        computePlatformSplit(retainedCents);

      // Lock tier and release seats back to inventory; promo usage is intentionally NOT restored on confirmed refunds
      await tx.$queryRaw`
        SELECT id FROM ticket_tiers WHERE id = ${locked.tier_id} FOR UPDATE
      `;
      await tx.ticketTier.update({
        where: { id: locked.tier_id },
        data: { soldCount: { decrement: locked.quantity } },
      });

      return tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.REFUNDED,
          refundedAt: new Date(),
          refundedCents,
          platformFeeCents,
          organizerNetCents,
          refundReason: reason ?? null,
        },
        include: bookingInclude,
      });
    },
    { maxWait: 10000, timeout: 10000 },
  );
};

const expireBookingIfPending = async (bookingId: string): Promise<boolean> => {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<LockedBookingRow[]>`
        SELECT id, user_id, event_id, tier_id, promo_code_id, quantity, total_amount_cents, status, expires_at
        FROM bookings
        WHERE id = ${bookingId}
        FOR UPDATE
      `;

      const locked = rows[0];
      if (!locked || locked.status !== BookingStatus.PENDING) {
        return false;
      }

      if (locked.expires_at.getTime() > Date.now()) {
        return false;
      }

      await releasePendingHold(tx, locked, BookingStatus.EXPIRED);
      return true;
    },
    { maxWait: 10000, timeout: 10000 },
  );
};

const sweepExpiredBookings = async (): Promise<number> => {
  const candidates = await prisma.booking.findMany({
    where: {
      status: BookingStatus.PENDING,
      expiresAt: { lte: new Date() },
    },
    select: { id: true },
    take: 100,
  });

  let expiredCount = 0;
  for (const item of candidates) {
    const didExpire = await expireBookingIfPending(item.id);
    if (didExpire) expiredCount += 1;
  }

  return expiredCount;
};

export const BookingService = {
  createBooking,
  confirmBooking,
  cancelPendingBooking,
  refundBooking,
  getMyBookings,
  expireBookingIfPending,
  sweepExpiredBookings,
  releasePendingHold,
  bookingInclude,
};
