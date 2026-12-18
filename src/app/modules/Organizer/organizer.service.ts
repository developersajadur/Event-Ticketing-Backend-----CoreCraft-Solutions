import { BookingStatus, Role } from '@prisma/client';
import status from 'http-status';
import AppError from '../../helpers/AppError';
import prisma from '../../shared/prisma';

async function buildEventSummary(eventId: string) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      tiers: { orderBy: { name: 'asc' } },
    },
  });

  if (!event) {
    throw new AppError(status.NOT_FOUND, 'Event not found');
  }

  const financialAgg = await prisma.booking.aggregate({
    where: {
      eventId,
      status: { in: [BookingStatus.CONFIRMED, BookingStatus.REFUNDED] },
    },
    _sum: {
      totalAmountCents: true,
      refundedCents: true,
      platformFeeCents: true,
      organizerNetCents: true,
    },
  });

  const grossConfirmedCents = financialAgg._sum.totalAmountCents ?? 0;
  const totalRefundedCents = financialAgg._sum.refundedCents ?? 0;
  const platformFeeCents = financialAgg._sum.platformFeeCents ?? 0;
  const organizerNetCents = financialAgg._sum.organizerNetCents ?? 0;
  const netSalesCents = grossConfirmedCents - totalRefundedCents;

  const tiers = event.tiers.map((tier) => ({
    id: tier.id,
    name: tier.name,
    priceCents: tier.priceCents,
    capacity: tier.capacity,
    soldCount: tier.soldCount,
    reservedCount: tier.reservedCount,
    availableCount: Math.max(
      0,
      tier.capacity - tier.soldCount - tier.reservedCount,
    ),
  }));

  const ticketsSoldTotal = tiers.reduce((acc, t) => acc + t.soldCount, 0);
  const ticketsReservedTotal = tiers.reduce(
    (acc, t) => acc + t.reservedCount,
    0,
  );
  const ticketsAvailableTotal = tiers.reduce(
    (acc, t) => acc + t.availableCount,
    0,
  );

  return {
    eventId: event.id,
    title: event.title,
    venue: event.venue,
    venueCapacity: event.venueCapacity,
    startsAt: event.startsAt,
    status: event.status,
    ticketsSoldTotal,
    ticketsReservedTotal,
    ticketsAvailableTotal,
    grossConfirmedCents,
    totalRefundedCents,
    netSalesCents,
    platformFeeCents,
    organizerNetCents,
    tiers,
  };
}

const getEventSummary = async (
  eventId: string,
  user: { id: string; role: Role },
) => {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, organizerId: true },
  });

  if (!event) {
    throw new AppError(status.NOT_FOUND, 'Event not found');
  }

  if (event.organizerId !== user.id && user.role !== Role.ADMIN) {
    throw new AppError(
      status.FORBIDDEN,
      'You do not have permission to view this event summary',
    );
  }

  return buildEventSummary(eventId);
};

const getOrganizerSummary = async (user: { id: string; role: Role }) => {
  const events = await prisma.event.findMany({
    where: user.role === Role.ADMIN ? {} : { organizerId: user.id },
    select: { id: true },
    orderBy: { startsAt: 'asc' },
  });

  const summaries = await Promise.all(
    events.map((e) => buildEventSummary(e.id)),
  );

  const totals = summaries.reduce(
    (acc, item) => ({
      ticketsSoldTotal: acc.ticketsSoldTotal + item.ticketsSoldTotal,
      ticketsReservedTotal:
        acc.ticketsReservedTotal + item.ticketsReservedTotal,
      grossConfirmedCents: acc.grossConfirmedCents + item.grossConfirmedCents,
      totalRefundedCents: acc.totalRefundedCents + item.totalRefundedCents,
      netSalesCents: acc.netSalesCents + item.netSalesCents,
      platformFeeCents: acc.platformFeeCents + item.platformFeeCents,
      organizerNetCents: acc.organizerNetCents + item.organizerNetCents,
    }),
    {
      ticketsSoldTotal: 0,
      ticketsReservedTotal: 0,
      grossConfirmedCents: 0,
      totalRefundedCents: 0,
      netSalesCents: 0,
      platformFeeCents: 0,
      organizerNetCents: 0,
    },
  );

  return {
    totals,
    events: summaries,
  };
};

export const OrganizerService = {
  getEventSummary,
  getOrganizerSummary,
};
