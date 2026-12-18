import {
  BookingStatus,
  DiscountType,
  Role,
  TicketTierName,
} from '@prisma/client';
import request from 'supertest';
import app from '../src/app';
import {
  closeExpiryQueue,
  scheduleBookingExpiry,
} from '../src/app/jobs/expiry.queue';
import { startExpiryWorker } from '../src/app/jobs/expiry.worker';
import { closeRedis } from '../src/app/jobs/redis';
import { BookingService } from '../src/app/modules/Booking/booking.service';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Automatic Reservation Expiry', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeExpiryQueue();
    await closeRedis();
    await prisma.$disconnect();
  });

  async function seedEventAndBuyer() {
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
        title: 'Expiry Show',
        venue: 'Hall A',
        venueCapacity: 50,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        tiers: {
          create: {
            name: TicketTierName.VIP,
            priceCents: 10000,
            capacity: 10,
          },
        },
      },
      include: { tiers: true },
    });

    const promo = await prisma.promoCode.create({
      data: {
        code: 'EXP10',
        eventId: event.id,
        discountType: DiscountType.PERCENT,
        discountValue: 10,
        maxUses: 1,
        createdById: org.user.id,
      },
    });

    return { org, buyer, event, tier: event.tiers[0], promo };
  }

  it('lazy guard expires past-due PENDING booking on confirm and frees seats + promo', async () => {
    const { buyer, event, tier, promo } = await seedEventAndBuyer();

    const reserveRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        eventId: event.id,
        tierId: tier.id,
        quantity: 2,
        promoCode: promo.code,
      });

    expect(reserveRes.status).toBe(201);
    const bookingId = reserveRes.body.data.id;

    await prisma.booking.update({
      where: { id: bookingId },
      data: { expiresAt: new Date(Date.now() - 5000) },
    });

    const confirmRes = await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`);

    expect(confirmRes.status).toBe(409);

    const [updatedBooking, updatedTier, updatedPromo] = await Promise.all([
      prisma.booking.findUniqueOrThrow({ where: { id: bookingId } }),
      prisma.ticketTier.findUniqueOrThrow({ where: { id: tier.id } }),
      prisma.promoCode.findUniqueOrThrow({ where: { id: promo.id } }),
    ]);

    expect(updatedBooking.status).toBe(BookingStatus.EXPIRED);
    expect(updatedTier.reservedCount).toBe(0);
    expect(updatedPromo.usedCount).toBe(0);
  });

  it('sweeper expires only past-due PENDING bookings and leaves active holds untouched', async () => {
    const { buyer, event, tier } = await seedEventAndBuyer();

    const past1 = await BookingService.createBooking(buyer.user.id, {
      eventId: event.id,
      tierId: tier.id,
      quantity: 2,
    });
    const active = await BookingService.createBooking(buyer.user.id, {
      eventId: event.id,
      tierId: tier.id,
      quantity: 3,
    });

    await prisma.booking.update({
      where: { id: past1.id },
      data: { expiresAt: new Date(Date.now() - 10_000) },
    });

    const expiredCount = await BookingService.sweepExpiredBookings();
    expect(expiredCount).toBe(1);

    const [b1, b2, updatedTier] = await Promise.all([
      prisma.booking.findUniqueOrThrow({ where: { id: past1.id } }),
      prisma.booking.findUniqueOrThrow({ where: { id: active.id } }),
      prisma.ticketTier.findUniqueOrThrow({ where: { id: tier.id } }),
    ]);

    expect(b1.status).toBe(BookingStatus.EXPIRED);
    expect(b2.status).toBe(BookingStatus.PENDING);
    expect(updatedTier.reservedCount).toBe(3);
  });

  it('BullMQ delayed worker automatically expires booking when TTL elapses', async () => {
    const { buyer, event, tier } = await seedEventAndBuyer();
    const worker = startExpiryWorker();

    try {
      const booking = await BookingService.createBooking(buyer.user.id, {
        eventId: event.id,
        tierId: tier.id,
        quantity: 4,
      });

      await prisma.booking.update({
        where: { id: booking.id },
        data: { expiresAt: new Date(Date.now() + 150) },
      });

      await scheduleBookingExpiry(booking.id, 200);

      // Poll briefly for BullMQ worker completion (max 4s)
      let statusNow: BookingStatus = BookingStatus.PENDING;
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const current = await prisma.booking.findUniqueOrThrow({
          where: { id: booking.id },
        });
        statusNow = current.status;
        if (statusNow === BookingStatus.EXPIRED) break;
        await new Promise((r) => setTimeout(r, 100));
      }

      expect(statusNow).toBe(BookingStatus.EXPIRED);
      const updatedTier = await prisma.ticketTier.findUniqueOrThrow({
        where: { id: tier.id },
      });
      expect(updatedTier.reservedCount).toBe(0);
    } finally {
      await worker.close();
    }
  });
});
