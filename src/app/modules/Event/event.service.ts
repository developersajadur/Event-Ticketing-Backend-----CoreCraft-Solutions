import { BookingStatus, EventStatus, Prisma, Role } from '@prisma/client';
import status from 'http-status';
import { PrismaQueryBuilder } from '../../builders/PrismaQueryBuilder';
import AppError from '../../helpers/AppError';
import prisma from '../../shared/prisma';
import { BookingService } from '../Booking/booking.service';
import {
  ICreateEventInput,
  IListEventsQuery,
  IUpdateEventInput,
} from './event.interface';

type EventWithRelations = Prisma.EventGetPayload<{
  include: {
    tiers: true;
    organizer: { select: { id: true; name: true; email: true } };
  };
}>;

export function formatEventResponse(event: EventWithRelations) {
  return {
    ...event,
    tiers: event.tiers.map((tier) => ({
      ...tier,
      availableCount: Math.max(
        0,
        tier.capacity - tier.soldCount - tier.reservedCount,
      ),
    })),
  };
}

const createEvent = async (organizerId: string, payload: ICreateEventInput) => {
  const created = await prisma.event.create({
    data: {
      organizerId,
      title: payload.title,
      description: payload.description ?? '',
      venue: payload.venue,
      venueCapacity: payload.venueCapacity,
      startsAt: new Date(payload.startsAt),
      status: EventStatus.PUBLISHED,
      tiers: {
        create: payload.tiers.map((tier) => ({
          name: tier.name,
          priceCents: tier.priceCents,
          capacity: tier.capacity,
        })),
      },
    },
    include: {
      tiers: { orderBy: { name: 'asc' } },
      organizer: { select: { id: true, name: true, email: true } },
    },
  });

  return formatEventResponse(created);
};

const listEvents = async (query: IListEventsQuery) => {
  const where: Prisma.EventWhereInput = query.includeCancelled
    ? {}
    : { status: EventStatus.PUBLISHED };

  const result = await PrismaQueryBuilder<EventWithRelations>({
    model: prisma.event,
    where,
    searchFields: ['title', 'venue', 'description'],
    search: query.search ?? '',
    sortField: 'startsAt',
    sortOrder: 'asc',
    include: {
      tiers: { orderBy: { name: 'asc' } },
      organizer: { select: { id: true, name: true, email: true } },
    },
    page: query.page ?? 1,
    limit: query.limit ?? 20,
  });

  return {
    meta: result.meta,
    data: result.data.map(formatEventResponse),
  };
};

const getEventById = async (eventId: string) => {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      tiers: { orderBy: { name: 'asc' } },
      organizer: { select: { id: true, name: true, email: true } },
    },
  });

  if (!event) {
    throw new AppError(status.NOT_FOUND, 'Event not found');
  }

  return formatEventResponse(event);
};

const updateEvent = async (
  eventId: string,
  user: { id: string; role: Role },
  payload: IUpdateEventInput,
) => {
  const existing = await prisma.event.findUnique({
    where: { id: eventId },
    include: { tiers: true },
  });

  if (!existing) {
    throw new AppError(status.NOT_FOUND, 'Event not found');
  }

  if (existing.organizerId !== user.id && user.role !== Role.ADMIN) {
    throw new AppError(
      status.FORBIDDEN,
      'You do not have permission to update this event',
    );
  }

  if (existing.status === EventStatus.CANCELLED) {
    throw new AppError(status.CONFLICT, 'Cannot update a cancelled event');
  }

  if (payload.venueCapacity !== undefined) {
    const allocated = existing.tiers.reduce((sum, t) => sum + t.capacity, 0);
    if (payload.venueCapacity < allocated) {
      throw new AppError(
        status.BAD_REQUEST,
        `venueCapacity (${payload.venueCapacity}) cannot be less than allocated tier capacity (${allocated})`,
      );
    }
  }

  if (payload.startsAt !== undefined) {
    if (new Date(payload.startsAt).getTime() <= Date.now()) {
      throw new AppError(
        status.BAD_REQUEST,
        'Event start time must be in the future',
      );
    }
  }

  const updated = await prisma.event.update({
    where: { id: eventId },
    data: {
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.description !== undefined
        ? { description: payload.description }
        : {}),
      ...(payload.venue !== undefined ? { venue: payload.venue } : {}),
      ...(payload.venueCapacity !== undefined
        ? { venueCapacity: payload.venueCapacity }
        : {}),
      ...(payload.startsAt !== undefined
        ? { startsAt: new Date(payload.startsAt) }
        : {}),
    },
    include: {
      tiers: { orderBy: { name: 'asc' } },
      organizer: { select: { id: true, name: true, email: true } },
    },
  });

  return formatEventResponse(updated);
};

const cancelEvent = async (
  eventId: string,
  user: { id: string; role: Role },
) => {
  return prisma.$transaction(
    async (tx) => {
      const eventRows = await tx.$queryRaw<
        Array<{ id: string; organizer_id: string; status: EventStatus }>
      >`
        SELECT id, organizer_id, status
        FROM events
        WHERE id = ${eventId}
        FOR UPDATE
      `;

      const lockedEvent = eventRows[0];
      if (!lockedEvent) {
        throw new AppError(status.NOT_FOUND, 'Event not found');
      }

      if (lockedEvent.organizer_id !== user.id && user.role !== Role.ADMIN) {
        throw new AppError(
          status.FORBIDDEN,
          'You do not have permission to cancel this event',
        );
      }

      if (lockedEvent.status === EventStatus.CANCELLED) {
        throw new AppError(status.CONFLICT, 'Event is already cancelled');
      }

      const bookings = await tx.$queryRaw<
        Array<{
          id: string;
          tier_id: string;
          promo_code_id: string | null;
          quantity: number;
          total_amount_cents: number;
          status: BookingStatus;
        }>
      >`
        SELECT id, tier_id, promo_code_id, quantity, total_amount_cents, status
        FROM bookings
        WHERE event_id = ${eventId} AND status IN ('PENDING', 'CONFIRMED')
        ORDER BY id
        FOR UPDATE
      `;

      let expiredPendingCount = 0;
      let refundedBookingsCount = 0;
      const now = new Date();

      for (const b of bookings) {
        if (b.status === BookingStatus.PENDING) {
          await BookingService.releasePendingHold(tx, b, BookingStatus.EXPIRED);
          expiredPendingCount += 1;
        } else if (b.status === BookingStatus.CONFIRMED) {
          await tx.ticketTier.update({
            where: { id: b.tier_id },
            data: { soldCount: { decrement: b.quantity } },
          });
          await tx.booking.update({
            where: { id: b.id },
            data: {
              status: BookingStatus.REFUNDED,
              refundedAt: now,
              refundedCents: b.total_amount_cents,
              platformFeeCents: 0,
              organizerNetCents: 0,
              refundReason: 'Event cancelled by organizer',
            },
          });
          refundedBookingsCount += 1;
        }
      }

      const cancelledEvent = await tx.event.update({
        where: { id: eventId },
        data: { status: EventStatus.CANCELLED },
        include: {
          tiers: { orderBy: { name: 'asc' } },
          organizer: { select: { id: true, name: true, email: true } },
        },
      });

      return {
        event: formatEventResponse(cancelledEvent),
        refundedBookingsCount,
        expiredPendingCount,
      };
    },
    { maxWait: 15000, timeout: 15000 },
  );
};

export const EventService = {
  createEvent,
  listEvents,
  getEventById,
  updateEvent,
  cancelEvent,
};
