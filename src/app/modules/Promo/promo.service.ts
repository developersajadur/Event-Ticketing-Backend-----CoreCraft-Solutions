import { DiscountType, PromoCode, Role } from '@prisma/client';
import status from 'http-status';
import AppError from '../../helpers/AppError';
import prisma from '../../shared/prisma';
import { ICreatePromoInput, IValidatePromoInput } from './promo.interface';

export function calculateDiscountCents(
  subtotalCents: number,
  discountType: DiscountType,
  discountValue: number,
): number {
  if (subtotalCents <= 0) return 0;

  const rawDiscount =
    discountType === DiscountType.PERCENT
      ? Math.round((subtotalCents * discountValue) / 100)
      : discountValue;

  return Math.max(0, Math.min(subtotalCents, rawDiscount));
}

export function assertPromoEligible(
  promo: Pick<
    PromoCode,
    'isActive' | 'expiresAt' | 'eventId' | 'usedCount' | 'maxUses' | 'code'
  >,
  targetEventId: string,
): void {
  if (!promo.isActive) {
    throw new AppError(status.BAD_REQUEST, 'Promo code is inactive');
  }

  if (promo.expiresAt && promo.expiresAt.getTime() <= Date.now()) {
    throw new AppError(status.BAD_REQUEST, 'Promo code has expired');
  }

  if (promo.eventId && promo.eventId !== targetEventId) {
    throw new AppError(
      status.BAD_REQUEST,
      'Promo code is not valid for this event',
    );
  }

  if (promo.usedCount >= promo.maxUses) {
    throw new AppError(
      status.CONFLICT,
      'Promo code has reached its maximum usage limit',
    );
  }
}

const createPromo = async (
  user: { id: string; role: Role },
  payload: ICreatePromoInput,
) => {
  if (user.role === Role.ORGANIZER) {
    if (!payload.eventId) {
      throw new AppError(
        status.FORBIDDEN,
        'Organizers must scope promo codes to one of their own events',
      );
    }

    const event = await prisma.event.findUnique({
      where: { id: payload.eventId },
      select: { id: true, organizerId: true },
    });

    if (!event) {
      throw new AppError(status.NOT_FOUND, 'Event not found');
    }

    if (event.organizerId !== user.id) {
      throw new AppError(
        status.FORBIDDEN,
        'You can only create promo codes for your own events',
      );
    }
  } else if (payload.eventId) {
    const event = await prisma.event.findUnique({
      where: { id: payload.eventId },
      select: { id: true },
    });
    if (!event) {
      throw new AppError(status.NOT_FOUND, 'Event not found');
    }
  }

  const normalizedCode = payload.code.trim().toUpperCase();

  return prisma.promoCode.create({
    data: {
      code: normalizedCode,
      eventId: payload.eventId ?? null,
      discountType: payload.discountType,
      discountValue: payload.discountValue,
      maxUses: payload.maxUses,
      expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
      createdById: user.id,
    },
  });
};

const listPromos = async (user: { id: string; role: Role }) => {
  return prisma.promoCode.findMany({
    where:
      user.role === Role.ADMIN
        ? {}
        : {
            OR: [{ createdById: user.id }, { event: { organizerId: user.id } }],
          },
    include: {
      event: { select: { id: true, title: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
};

const validatePromoPreview = async (payload: IValidatePromoInput) => {
  const normalizedCode = payload.code.trim().toUpperCase();

  const [promo, tier] = await Promise.all([
    prisma.promoCode.findUnique({ where: { code: normalizedCode } }),
    prisma.ticketTier.findUnique({
      where: { id: payload.tierId },
      include: { event: { select: { id: true, status: true } } },
    }),
  ]);

  if (!tier || tier.eventId !== payload.eventId) {
    throw new AppError(
      status.NOT_FOUND,
      'Ticket tier not found for this event',
    );
  }

  if (!promo) {
    throw new AppError(status.NOT_FOUND, 'Promo code not found');
  }

  assertPromoEligible(promo, payload.eventId);

  const subtotalCents = tier.priceCents * payload.quantity;
  const discountCents = calculateDiscountCents(
    subtotalCents,
    promo.discountType,
    promo.discountValue,
  );

  return {
    code: promo.code,
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    remainingUses: promo.maxUses - promo.usedCount,
    subtotalCents,
    discountCents,
    finalAmountCents: subtotalCents - discountCents,
  };
};

export const PromoService = {
  createPromo,
  listPromos,
  validatePromoPreview,
};
