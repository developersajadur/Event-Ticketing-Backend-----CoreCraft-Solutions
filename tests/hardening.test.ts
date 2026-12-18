import { EventStatus, Role, TicketTierName } from '@prisma/client';
import express from 'express';
import request from 'supertest';
import app from '../src/app';
import { DEV_DEFAULT_REFRESH_SECRET, parseEnv } from '../src/app/config';
import { closeExpiryQueue, getExpiryQueue } from '../src/app/jobs/expiry.queue';
import { startExpiryWorker } from '../src/app/jobs/expiry.worker';
import { closeRedis, getRedisClient } from '../src/app/jobs/redis';
import globalErrorHandler from '../src/app/middlewares/globalErrorhandler';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Review Hardening & Edge Cases', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeExpiryQueue();
    await closeRedis();
    await prisma.$disconnect();
  });

  it('attaches error listeners on Redis, BullMQ Queue, and BullMQ Worker so transient errors do not crash', async () => {
    const redis = getRedisClient();
    const queue = getExpiryQueue();
    const worker = startExpiryWorker();

    try {
      expect(redis.listenerCount('error')).toBeGreaterThanOrEqual(1);
      expect(queue.listenerCount('error')).toBeGreaterThanOrEqual(1);
      expect(worker.listenerCount('error')).toBeGreaterThanOrEqual(1);

      expect(() =>
        redis.emit('error', new Error('simulated transient redis error')),
      ).not.toThrow();
    } finally {
      await worker.close();
    }
  });

  it('never leaves an orphaned PENDING booking when createBooking races with cancelEvent', async () => {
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
        title: 'Race Concert',
        venue: 'Hall A',
        venueCapacity: 50,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        tiers: {
          create: {
            name: TicketTierName.REGULAR,
            priceCents: 3000,
            capacity: 50,
          },
        },
      },
      include: { tiers: true },
    });

    const tierId = event.tiers[0].id;

    // Run 10 concurrent booking attempts alongside cancelEvent
    const bookingCalls = Array.from({ length: 10 }, () =>
      request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ eventId: event.id, tierId, quantity: 1 }),
    );
    const cancelCall = request(app)
      .post(`/api/events/${event.id}/cancel`)
      .set('Authorization', `Bearer ${org.token}`);

    const results = await Promise.all([...bookingCalls, cancelCall]);
    const cancelRes = results[results.length - 1];
    expect(cancelRes.status).toBe(200);

    const [finalEvent, orphanedPending, finalTier] = await Promise.all([
      prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
      prisma.booking.count({
        where: { eventId: event.id, status: 'PENDING' },
      }),
      prisma.ticketTier.findUniqueOrThrow({ where: { id: tierId } }),
    ]);

    expect(finalEvent.status).toBe(EventStatus.CANCELLED);
    expect(orphanedPending).toBe(0);
    expect(finalTier.reservedCount).toBe(0);
  });

  it('returns 401 Unauthorized for invalid JWT, expired-format, and bare Bearer header', async () => {
    const bareBearer = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer ');
    expect(bareBearer.status).toBe(401);

    const justBearer = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer');
    expect(justBearer.status).toBe(401);

    const invalidJwt = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidJwt.status).toBe(401);
  });

  it('rejects missing or default JWT_ACCESS_SECRET / JWT_REFRESH_SECRET when NODE_ENV is production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
      }),
    ).toThrow();

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
        JWT_ACCESS_SECRET: 'super-strong-production-access-secret-32c',
        JWT_REFRESH_SECRET: DEV_DEFAULT_REFRESH_SECRET,
      }),
    ).toThrow();

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
        JWT_ACCESS_SECRET: 'same-secret-used-for-both-tokens-32c',
        JWT_REFRESH_SECRET: 'same-secret-used-for-both-tokens-32c',
      }),
    ).toThrow();

    const ok = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
      JWT_ACCESS_SECRET: 'super-strong-production-access-secret-32c',
      JWT_REFRESH_SECRET: 'super-strong-production-refresh-secret-32c',
    });
    expect(ok.node_env).toBe('production');
  });

  it('returns 400 on malformed JSON body and sanitizes unexpected 500 errors outside development', async () => {
    const malformedRes = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken');
    expect(malformedRes.status).toBe(400);

    // Verify globalErrorHandler hides internal error message on non-AppError 500 when not in dev
    const miniApp = express();
    miniApp.get('/boom', () => {
      throw new Error('sensitive postgres connection string leaked');
    });
    miniApp.use(globalErrorHandler);

    const boomRes = await request(miniApp).get('/boom');
    expect(boomRes.status).toBe(500);
    expect(boomRes.body.message).toBe('Internal Server Error');
    expect(JSON.stringify(boomRes.body)).not.toContain('sensitive postgres');
  });

  it('validates pagination query params on GET /api/users', async () => {
    const admin = await createTestUser({
      email: 'admin@example.com',
      role: Role.ADMIN,
    });

    const badPage = await request(app)
      .get('/api/users?page=0')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(badPage.status).toBe(400);

    const badLimit = await request(app)
      .get('/api/users?limit=500')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(badLimit.status).toBe(400);

    const validRes = await request(app)
      .get('/api/users?page=1&limit=10')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(validRes.status).toBe(200);
    expect(validRes.body.data).toHaveLength(1);
  });
});
