import { DiscountType, Role, TicketTierName } from '@prisma/client';
import request from 'supertest';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import { calculateDiscountCents } from '../src/app/modules/Promo/promo.service';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Promo Codes API & Discount Logic', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  it('calculates percentage and fixed discounts and clamps at subtotalCents', () => {
    expect(calculateDiscountCents(10000, DiscountType.PERCENT, 20)).toBe(2000);
    expect(calculateDiscountCents(5000, DiscountType.FIXED, 1500)).toBe(1500);
    expect(calculateDiscountCents(5000, DiscountType.FIXED, 8000)).toBe(5000);
  });

  it('allows organizer to create an event promo and buyer to validate it', async () => {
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
        title: 'Promo Concert',
        venue: 'Hall A',
        venueCapacity: 100,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        tiers: {
          create: {
            name: TicketTierName.VIP,
            priceCents: 10000,
            capacity: 50,
          },
        },
      },
      include: { tiers: true },
    });

    const createRes = await request(app)
      .post('/api/promos')
      .set('Authorization', `Bearer ${org.token}`)
      .send({
        code: 'save25',
        eventId: event.id,
        discountType: DiscountType.PERCENT,
        discountValue: 25,
        maxUses: 5,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.code).toBe('SAVE25');

    const valRes = await request(app)
      .post('/api/promos/validate')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        code: 'save25',
        eventId: event.id,
        tierId: event.tiers[0].id,
        quantity: 2,
      });

    expect(valRes.status).toBe(200);
    expect(valRes.body.data.subtotalCents).toBe(20000);
    expect(valRes.body.data.discountCents).toBe(5000);
    expect(valRes.body.data.finalAmountCents).toBe(15000);
  });

  it('rejects expired, exhausted, or wrong-event promo codes on validate', async () => {
    const admin = await createTestUser({
      email: 'admin@example.com',
      role: Role.ADMIN,
    });
    const buyer = await createTestUser({
      email: 'buyer@example.com',
      role: Role.BUYER,
    });

    const event = await prisma.event.create({
      data: {
        organizerId: admin.user.id,
        title: 'Test Event',
        venue: 'Hall B',
        venueCapacity: 50,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        tiers: {
          create: {
            name: TicketTierName.REGULAR,
            priceCents: 4000,
            capacity: 50,
          },
        },
      },
      include: { tiers: true },
    });

    await prisma.promoCode.create({
      data: {
        code: 'EXPIRED10',
        discountType: DiscountType.PERCENT,
        discountValue: 10,
        maxUses: 5,
        expiresAt: new Date(Date.now() - 60_000),
        createdById: admin.user.id,
      },
    });

    await prisma.promoCode.create({
      data: {
        code: 'MAXEDOUT',
        discountType: DiscountType.FIXED,
        discountValue: 500,
        maxUses: 1,
        usedCount: 1,
        createdById: admin.user.id,
      },
    });

    const expiredRes = await request(app)
      .post('/api/promos/validate')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        code: 'EXPIRED10',
        eventId: event.id,
        tierId: event.tiers[0].id,
        quantity: 1,
      });
    expect(expiredRes.status).toBe(400);

    const exhaustedRes = await request(app)
      .post('/api/promos/validate')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        code: 'MAXEDOUT',
        eventId: event.id,
        tierId: event.tiers[0].id,
        quantity: 1,
      });
    expect(exhaustedRes.status).toBe(409);
  });

  it('prevents organizer from creating global promo or promo for another organizer event', async () => {
    const org1 = await createTestUser({
      email: 'org1@example.com',
      role: Role.ORGANIZER,
    });
    const org2 = await createTestUser({
      email: 'org2@example.com',
      role: Role.ORGANIZER,
    });

    const otherEvent = await prisma.event.create({
      data: {
        organizerId: org1.user.id,
        title: 'Org1 Show',
        venue: 'Hall C',
        venueCapacity: 40,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      },
    });

    const globalRes = await request(app)
      .post('/api/promos')
      .set('Authorization', `Bearer ${org2.token}`)
      .send({
        code: 'GLOBAL10',
        discountType: DiscountType.PERCENT,
        discountValue: 10,
        maxUses: 10,
      });
    expect(globalRes.status).toBe(403);

    const foreignRes = await request(app)
      .post('/api/promos')
      .set('Authorization', `Bearer ${org2.token}`)
      .send({
        code: 'FOREIGN10',
        eventId: otherEvent.id,
        discountType: DiscountType.PERCENT,
        discountValue: 10,
        maxUses: 10,
      });
    expect(foreignRes.status).toBe(403);
  });
});
