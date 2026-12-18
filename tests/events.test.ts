import { Role, TicketTierName } from '@prisma/client';
import request from 'supertest';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Events & Ticket Tiers API', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  const futureDate = () =>
    new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

  it('allows ORGANIZER to create an event with VIP and REGULAR tiers within venueCapacity', async () => {
    const { token } = await createTestUser({
      email: 'org@example.com',
      role: Role.ORGANIZER,
    });

    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Tech Rock Night',
        description: 'Live concert',
        venue: 'Main Auditorium',
        venueCapacity: 100,
        startsAt: futureDate(),
        tiers: [
          { name: TicketTierName.VIP, priceCents: 10000, capacity: 30 },
          { name: TicketTierName.REGULAR, priceCents: 4000, capacity: 70 },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.data.venueCapacity).toBe(100);
    expect(res.body.data.tiers).toHaveLength(2);
    const vip = res.body.data.tiers.find(
      (t: { name: string }) => t.name === 'VIP',
    );
    expect(vip.availableCount).toBe(30);
  });

  it('rejects event creation when sum of tier capacities exceeds venueCapacity', async () => {
    const { token } = await createTestUser({
      email: 'org@example.com',
      role: Role.ORGANIZER,
    });

    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Oversold Hall',
        venue: 'Main Auditorium',
        venueCapacity: 100,
        startsAt: futureDate(),
        tiers: [
          { name: TicketTierName.VIP, priceCents: 10000, capacity: 60 },
          { name: TicketTierName.REGULAR, priceCents: 4000, capacity: 60 },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('forbids BUYER from creating events', async () => {
    const { token } = await createTestUser({
      email: 'buyer@example.com',
      role: Role.BUYER,
    });

    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Unauthorized Event',
        venue: 'Hall',
        venueCapacity: 50,
        startsAt: futureDate(),
        tiers: [
          { name: TicketTierName.REGULAR, priceCents: 2000, capacity: 50 },
        ],
      });

    expect(res.status).toBe(403);
  });

  it('lists published events and fetches event detail with computed availableCount', async () => {
    const { token } = await createTestUser({
      email: 'org@example.com',
      role: Role.ORGANIZER,
    });

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'City Jazz Fest',
        venue: 'Jazz Hall',
        venueCapacity: 80,
        startsAt: futureDate(),
        tiers: [
          { name: TicketTierName.VIP, priceCents: 9000, capacity: 20 },
          { name: TicketTierName.REGULAR, priceCents: 3000, capacity: 60 },
        ],
      });

    const eventId = created.body.data.id;

    const listRes = await request(app).get('/api/events');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].tiers[0].availableCount).toBeGreaterThan(0);

    const detailRes = await request(app).get(`/api/events/${eventId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.title).toBe('City Jazz Fest');
  });

  it('allows owner ORGANIZER to update event and rejects another ORGANIZER', async () => {
    const org1 = await createTestUser({
      email: 'org1@example.com',
      role: Role.ORGANIZER,
    });
    const org2 = await createTestUser({
      email: 'org2@example.com',
      role: Role.ORGANIZER,
    });

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${org1.token}`)
      .send({
        title: 'Original Title',
        venue: 'Main Hall',
        venueCapacity: 100,
        startsAt: futureDate(),
        tiers: [
          { name: TicketTierName.REGULAR, priceCents: 3000, capacity: 80 },
        ],
      });

    const eventId = created.body.data.id;

    const forbiddenPatch = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${org2.token}`)
      .send({ title: 'Hijacked Title' });
    expect(forbiddenPatch.status).toBe(403);

    const okPatch = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${org1.token}`)
      .send({ title: 'Updated Title' });
    expect(okPatch.status).toBe(200);
    expect(okPatch.body.data.title).toBe('Updated Title');
  });
});
