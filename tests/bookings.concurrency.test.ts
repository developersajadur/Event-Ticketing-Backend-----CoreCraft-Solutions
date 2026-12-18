import {
  BookingStatus,
  DiscountType,
  Role,
  TicketTierName,
} from '@prisma/client';
import request from 'supertest';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Bookings Core & High-Concurrency Locking', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  async function seedEventAndBuyers() {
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
        title: 'Concurrency Concert',
        venue: '100-Seat Hall',
        venueCapacity: 100,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        tiers: {
          create: [
            { name: TicketTierName.VIP, priceCents: 10000, capacity: 10 },
            { name: TicketTierName.REGULAR, priceCents: 5000, capacity: 50 },
          ],
        },
      },
      include: { tiers: true },
    });

    const vipTier = event.tiers.find((t) => t.name === TicketTierName.VIP)!;
    const regularTier = event.tiers.find(
      (t) => t.name === TicketTierName.REGULAR,
    )!;

    return { org, buyer, event, vipTier, regularTier };
  }

  it('prevents overbooking when 60 concurrent requests compete for a 10-seat tier', async () => {
    const { buyer, event, vipTier } = await seedEventAndBuyers();

    const requests = Array.from({ length: 60 }, () =>
      request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          eventId: event.id,
          tierId: vipTier.id,
          quantity: 1,
        }),
    );

    const responses = await Promise.all(requests);
    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(10);
    expect(conflicts).toHaveLength(50);

    const refreshedTier = await prisma.ticketTier.findUniqueOrThrow({
      where: { id: vipTier.id },
    });
    expect(refreshedTier.reservedCount).toBe(10);
    expect(refreshedTier.soldCount).toBe(0);
    expect(
      refreshedTier.soldCount + refreshedTier.reservedCount,
    ).toBeLessThanOrEqual(refreshedTier.capacity);
  });

  it('prevents promo over-redemption when 20 concurrent requests share a maxUses=1 promo', async () => {
    const { org, buyer, event, regularTier } = await seedEventAndBuyers();

    const promo = await prisma.promoCode.create({
      data: {
        code: 'ONLYONE',
        eventId: event.id,
        discountType: DiscountType.PERCENT,
        discountValue: 20,
        maxUses: 1,
        createdById: org.user.id,
      },
    });

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${buyer.token}`)
          .send({
            eventId: event.id,
            tierId: regularTier.id,
            quantity: 1,
            promoCode: promo.code,
          }),
      ),
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(19);

    const refreshedPromo = await prisma.promoCode.findUniqueOrThrow({
      where: { id: promo.id },
    });
    expect(refreshedPromo.usedCount).toBe(1);
  });

  it('confirms a pending booking idempotently and computes 10% platform fee split', async () => {
    const { buyer, event, vipTier } = await seedEventAndBuyers();

    const reserveRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: vipTier.id,
        quantity: 2,
      });
    expect(reserveRes.status).toBe(201);
    const bookingId = reserveRes.body.data.id;

    const confirm1 = await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(confirm1.status).toBe(200);
    expect(confirm1.body.data.status).toBe(BookingStatus.CONFIRMED);
    expect(confirm1.body.data.totalAmountCents).toBe(20000);
    expect(confirm1.body.data.platformFeeCents).toBe(2000);
    expect(confirm1.body.data.organizerNetCents).toBe(18000);

    const confirm2 = await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(confirm2.status).toBe(200);

    const tier = await prisma.ticketTier.findUniqueOrThrow({
      where: { id: vipTier.id },
    });
    expect(tier.soldCount).toBe(2);
    expect(tier.reservedCount).toBe(0);
  });

  it('cancels a pending booking, releases seats, and restores promo code usage', async () => {
    const { org, buyer, event, regularTier } = await seedEventAndBuyers();

    const promo = await prisma.promoCode.create({
      data: {
        code: 'HOLD10',
        eventId: event.id,
        discountType: DiscountType.FIXED,
        discountValue: 1000,
        maxUses: 1,
        createdById: org.user.id,
      },
    });

    const reserveRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: regularTier.id,
        quantity: 3,
        promoCode: 'HOLD10',
      });
    expect(reserveRes.status).toBe(201);
    expect(reserveRes.body.data.totalAmountCents).toBe(14000);

    const cancelRes = await request(app)
      .post(`/api/bookings/${reserveRes.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe(BookingStatus.CANCELLED);

    const [tier, updatedPromo] = await Promise.all([
      prisma.ticketTier.findUniqueOrThrow({ where: { id: regularTier.id } }),
      prisma.promoCode.findUniqueOrThrow({ where: { id: promo.id } }),
    ]);

    expect(tier.reservedCount).toBe(0);
    expect(updatedPromo.usedCount).toBe(0);
  });

  it('rejects zero or non-integer quantities and lists only caller bookings in /me', async () => {
    const { buyer, event, vipTier } = await seedEventAndBuyers();
    const otherBuyer = await createTestUser({
      email: 'other@example.com',
      role: Role.BUYER,
    });

    const zeroRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, tierId: vipTier.id, quantity: 0 });
    expect(zeroRes.status).toBe(400);

    const floatRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, tierId: vipTier.id, quantity: 1.5 });
    expect(floatRes.status).toBe(400);

    await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, tierId: vipTier.id, quantity: 1 });

    await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${otherBuyer.token}`)
      .send({ eventId: event.id, tierId: vipTier.id, quantity: 1 });

    const myRes = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${buyer.token}`);

    expect(myRes.status).toBe(200);
    expect(myRes.body.data).toHaveLength(1);
    expect(myRes.body.data[0].userId).toBe(buyer.user.id);
  });
});
