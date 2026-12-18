import {
  BookingStatus,
  DiscountType,
  EventStatus,
  Role,
  TicketTierName,
} from '@prisma/client';
import request from 'supertest';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Refund Policy, Event Cancellation & Organizer Earnings', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  async function setupEvent(hoursFromNow: number) {
    const org = await createTestUser({
      email: 'org@example.com',
      role: Role.ORGANIZER,
    });
    const buyer = await createTestUser({
      email: 'buyer@example.com',
      role: Role.BUYER,
    });

    const event = await prisma.event.create({
      data: {
        organizerId: org.user.id,
        title: `Event ${hoursFromNow}h`,
        venue: 'Main Hall',
        venueCapacity: 100,
        startsAt: new Date(Date.now() + hoursFromNow * 60 * 60 * 1000),
        tiers: {
          create: [
            { name: TicketTierName.VIP, priceCents: 10000, capacity: 30 },
            { name: TicketTierName.REGULAR, priceCents: 5000, capacity: 70 },
          ],
        },
      },
      include: { tiers: true },
    });

    return {
      org,
      buyer,
      event,
      vipTier: event.tiers.find((t) => t.name === TicketTierName.VIP)!,
      regularTier: event.tiers.find((t) => t.name === TicketTierName.REGULAR)!,
    };
  }

  it('gives 100% refund >48h before event, frees seats, and does NOT restore promo usage', async () => {
    const { org, buyer, event, vipTier } = await setupEvent(72);

    const promo = await prisma.promoCode.create({
      data: {
        code: 'NOREUSE',
        eventId: event.id,
        discountType: DiscountType.PERCENT,
        discountValue: 20,
        maxUses: 1,
        createdById: org.user.id,
      },
    });

    const reserveRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: vipTier.id,
        quantity: 2,
        promoCode: 'NOREUSE',
      });
    const bookingId = reserveRes.body.data.id;

    await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    const refundRes = await request(app)
      .post(`/api/bookings/${bookingId}/refund`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ reason: 'Cannot attend' });

    expect(refundRes.status).toBe(200);
    expect(refundRes.body.data.status).toBe(BookingStatus.REFUNDED);
    expect(refundRes.body.data.refundedCents).toBe(16000);
    expect(refundRes.body.data.platformFeeCents).toBe(0);
    expect(refundRes.body.data.organizerNetCents).toBe(0);

    const [updatedTier, updatedPromo] = await Promise.all([
      prisma.ticketTier.findUniqueOrThrow({ where: { id: vipTier.id } }),
      prisma.promoCode.findUniqueOrThrow({ where: { id: promo.id } }),
    ]);

    expect(updatedTier.soldCount).toBe(0);
    expect(updatedPromo.usedCount).toBe(1);
  });

  it('gives 50% refund between 24h and 48h and recalculates 10% fee on retained amount', async () => {
    const { buyer, event, regularTier } = await setupEvent(30);

    const reserveRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: regularTier.id,
        quantity: 1,
      });
    const bookingId = reserveRes.body.data.id;

    await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    const refundRes = await request(app)
      .post(`/api/bookings/${bookingId}/refund`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({});

    expect(refundRes.status).toBe(200);
    const data = refundRes.body.data;
    expect(data.refundedCents).toBe(2500);
    expect(data.platformFeeCents).toBe(250);
    expect(data.organizerNetCents).toBe(2250);
    expect(
      data.refundedCents + data.platformFeeCents + data.organizerNetCents,
    ).toBe(data.totalAmountCents);
  });

  it('rejects self-service buyer refund less than 24h before event start', async () => {
    const { buyer, event, regularTier } = await setupEvent(12);

    const reserveRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: regularTier.id,
        quantity: 1,
      });
    const bookingId = reserveRes.body.data.id;

    await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    const refundRes = await request(app)
      .post(`/api/bookings/${bookingId}/refund`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({});

    expect(refundRes.status).toBe(400);
  });

  it('cancels event by organizer and refunds 100% of confirmed bookings regardless of timing', async () => {
    const { org, buyer, event, vipTier, regularTier } = await setupEvent(2);

    const promo = await prisma.promoCode.create({
      data: {
        code: 'CANCELHOLD',
        eventId: event.id,
        discountType: DiscountType.FIXED,
        discountValue: 500,
        maxUses: 2,
        createdById: org.user.id,
      },
    });

    const b1 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, tierId: vipTier.id, quantity: 1 });
    await request(app)
      .post(`/api/bookings/${b1.body.data.id}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    const b2 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: regularTier.id,
        quantity: 1,
        promoCode: 'CANCELHOLD',
      });

    const cancelEventRes = await request(app)
      .post(`/api/events/${event.id}/cancel`)
      .set('Authorization', `Bearer ${org.token}`);

    expect(cancelEventRes.status).toBe(200);
    expect(cancelEventRes.body.data.event.status).toBe(EventStatus.CANCELLED);
    expect(cancelEventRes.body.data.refundedBookingsCount).toBe(1);
    expect(cancelEventRes.body.data.expiredPendingCount).toBe(1);

    const [confirmedAfter, pendingAfter, promoAfter] = await Promise.all([
      prisma.booking.findUniqueOrThrow({ where: { id: b1.body.data.id } }),
      prisma.booking.findUniqueOrThrow({ where: { id: b2.body.data.id } }),
      prisma.promoCode.findUniqueOrThrow({ where: { id: promo.id } }),
    ]);

    expect(confirmedAfter.status).toBe(BookingStatus.REFUNDED);
    expect(confirmedAfter.refundedCents).toBe(10000);
    expect(confirmedAfter.platformFeeCents).toBe(0);
    expect(pendingAfter.status).toBe(BookingStatus.EXPIRED);
    expect(promoAfter.usedCount).toBe(0);
  });

  it('computes accurate organizer event summary with 10% platform fee', async () => {
    const { org, buyer, event, vipTier, regularTier } = await setupEvent(30);

    // Booking 1: 2 VIP = $200, stays CONFIRMED -> fee $20, net $180
    const b1 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, tierId: vipTier.id, quantity: 2 });
    await request(app)
      .post(`/api/bookings/${b1.body.data.id}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    // Booking 2: 1 REGULAR = $50, CONFIRMED then 50% refunded -> retained $25, fee $2.50 (250c), net $22.50 (2250c)
    const b2 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, tierId: regularTier.id, quantity: 1 });
    await request(app)
      .post(`/api/bookings/${b2.body.data.id}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    await request(app)
      .post(`/api/bookings/${b2.body.data.id}/refund`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({})
      .expect(200);

    const summaryRes = await request(app)
      .get(`/api/organizer/events/${event.id}/summary`)
      .set('Authorization', `Bearer ${org.token}`);

    expect(summaryRes.status).toBe(200);
    const s = summaryRes.body.data;
    expect(s.ticketsSoldTotal).toBe(2);
    expect(s.grossConfirmedCents).toBe(25000);
    expect(s.totalRefundedCents).toBe(2500);
    expect(s.netSalesCents).toBe(22500);
    expect(s.platformFeeCents).toBe(2250);
    expect(s.organizerNetCents).toBe(20250);

    const overallRes = await request(app)
      .get('/api/organizer/summary')
      .set('Authorization', `Bearer ${org.token}`);
    expect(overallRes.status).toBe(200);
    expect(overallRes.body.data.events).toHaveLength(1);
    expect(overallRes.body.data.totals.organizerNetCents).toBe(20250);
  });
});
