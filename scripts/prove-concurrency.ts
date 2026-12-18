/**
 * Concurrency Proof Script:
 * Spins up an ephemeral HTTP server backed by PostgreSQL + Redis,
 * creates a 100-seat event (20 VIP + 80 Regular), fires 60 simultaneous
 * booking requests for VIP tickets (capacity 20), and verifies zero overbooking.
 */
import bcrypt from 'bcrypt';
import { Role, TicketTierName } from '@prisma/client';
import app from '../src/app';
import config from '../src/app/config';
import { jwtHelpers } from '../src/app/helpers/jwtHelpers';
import { closeExpiryQueue } from '../src/app/jobs/expiry.queue';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';

async function main() {
  const server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral HTTP port');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const hash = await bcrypt.hash('ProofPass123!', 4);
    const uniqueSuffix = Date.now();

    const organizer = await prisma.user.create({
      data: {
        name: 'Proof Organizer',
        email: `proof-org-${uniqueSuffix}@ticketing.dev`,
        password: hash,
        role: Role.ORGANIZER,
      },
    });

    const buyer = await prisma.user.create({
      data: {
        name: 'Proof Buyer',
        email: `proof-buyer-${uniqueSuffix}@ticketing.dev`,
        password: hash,
        role: Role.BUYER,
      },
    });

    const buyerToken = jwtHelpers.createToken(
      {
        id: buyer.id,
        email: buyer.email,
        role: buyer.role,
        tokenType: 'access',
      },
      config.jwt_access_secret,
      config.jwt_access_expires_in,
    );

    const event = await prisma.event.create({
      data: {
        organizerId: organizer.id,
        title: `Concurrency Proof Concert ${uniqueSuffix}`,
        venue: '100-Seat Hall',
        venueCapacity: 100,
        startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        tiers: {
          create: [
            { name: TicketTierName.VIP, priceCents: 12000, capacity: 20 },
            { name: TicketTierName.REGULAR, priceCents: 5000, capacity: 80 },
          ],
        },
      },
      include: { tiers: true },
    });

    const vipTier = event.tiers.find((t) => t.name === TicketTierName.VIP)!;
    const totalRequests = 60;

    console.log(
      `Sending ${totalRequests} concurrent POST /api/bookings requests for a ${vipTier.capacity}-seat VIP tier...`,
    );

    const start = Date.now();
    const responses = await Promise.all(
      Array.from({ length: totalRequests }, async () => {
        const res = await fetch(`${baseUrl}/api/bookings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${buyerToken}`,
          },
          body: JSON.stringify({
            eventId: event.id,
            tierId: vipTier.id,
            quantity: 1,
          }),
        });
        return res.status;
      }),
    );
    const durationMs = Date.now() - start;

    const succeeded = responses.filter((s) => s === 201).length;
    const rejectedConflict = responses.filter((s) => s === 409).length;
    const otherErrors = responses.filter((s) => s !== 201 && s !== 409);

    const finalTier = await prisma.ticketTier.findUniqueOrThrow({
      where: { id: vipTier.id },
    });

    console.log('--- Concurrency Proof Result ---');
    console.log(`Elapsed time      : ${durationMs}ms`);
    console.log(`Total requests    : ${totalRequests}`);
    console.log(`Succeeded (201)   : ${succeeded}`);
    console.log(`Rejected (409)    : ${rejectedConflict}`);
    console.log(`Other statuses    : ${otherErrors.length}`);
    console.log(
      `DB tier state     : capacity=${finalTier.capacity}, reserved=${finalTier.reservedCount}, sold=${finalTier.soldCount}`,
    );

    if (
      succeeded !== 20 ||
      rejectedConflict !== 40 ||
      otherErrors.length !== 0 ||
      finalTier.reservedCount + finalTier.soldCount > finalTier.capacity
    ) {
      throw new Error('Concurrency invariant failed!');
    }

    console.log('PASS: Zero overbooking confirmed.');

    // Clean up proof records
    await prisma.booking.deleteMany({ where: { eventId: event.id } });
    await prisma.event.delete({ where: { id: event.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [organizer.id, buyer.id] } },
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeExpiryQueue();
    await closeRedis();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
