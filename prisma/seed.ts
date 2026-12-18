import bcrypt from 'bcrypt';
import {
  DiscountType,
  EventStatus,
  PrismaClient,
  Role,
  TicketTierName,
} from '@prisma/client';
import config from '../src/app/config';

const prisma = new PrismaClient();

async function main() {
  const saltRounds = config.password_salt_rounds;

  const adminPassword = await bcrypt.hash('Admin123!', saltRounds);
  const organizerPassword = await bcrypt.hash('Organizer123!', saltRounds);
  const buyerPassword = await bcrypt.hash('Buyer123!', saltRounds);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@ticketing.dev' },
    update: {},
    create: {
      name: 'Platform Admin',
      email: 'admin@ticketing.dev',
      password: adminPassword,
      role: Role.ADMIN,
    },
  });

  const organizer = await prisma.user.upsert({
    where: { email: 'organizer@ticketing.dev' },
    update: {},
    create: {
      name: 'CoreCraft Events',
      email: 'organizer@ticketing.dev',
      password: organizerPassword,
      role: Role.ORGANIZER,
    },
  });

  await prisma.user.upsert({
    where: { email: 'buyer@ticketing.dev' },
    update: {},
    create: {
      name: 'Demo Buyer',
      email: 'buyer@ticketing.dev',
      password: buyerPassword,
      role: Role.BUYER,
    },
  });

  const existingConcert = await prisma.event.findFirst({
    where: { title: 'Grand Midnight Concert' },
  });

  let concertId = existingConcert?.id;

  if (!existingConcert) {
    const startsAt72h = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const concert = await prisma.event.create({
      data: {
        organizerId: organizer.id,
        title: 'Grand Midnight Concert',
        description:
          'Flagship 100-seat hall concert featuring VIP lounge and General Admission seating.',
        venue: 'CoreCraft Main Hall',
        venueCapacity: 100,
        startsAt: startsAt72h,
        status: EventStatus.PUBLISHED,
        tiers: {
          create: [
            {
              name: TicketTierName.VIP,
              priceCents: 12000,
              capacity: 30,
            },
            {
              name: TicketTierName.REGULAR,
              priceCents: 5000,
              capacity: 70,
            },
          ],
        },
      },
    });
    concertId = concert.id;
  }

  const existingAcoustic = await prisma.event.findFirst({
    where: { title: 'Indie Acoustic Night' },
  });

  if (!existingAcoustic) {
    const startsAt30h = new Date(Date.now() + 30 * 60 * 60 * 1000);
    await prisma.event.create({
      data: {
        organizerId: organizer.id,
        title: 'Indie Acoustic Night',
        description:
          'Intimate acoustic showcase demonstrating the 24-48h 50% refund window.',
        venue: 'Studio B Stage',
        venueCapacity: 60,
        startsAt: startsAt30h,
        status: EventStatus.PUBLISHED,
        tiers: {
          create: [
            {
              name: TicketTierName.VIP,
              priceCents: 8000,
              capacity: 20,
            },
            {
              name: TicketTierName.REGULAR,
              priceCents: 3500,
              capacity: 40,
            },
          ],
        },
      },
    });
  }

  await prisma.promoCode.upsert({
    where: { code: 'WELCOME20' },
    update: {},
    create: {
      code: 'WELCOME20',
      eventId: null,
      discountType: DiscountType.PERCENT,
      discountValue: 20,
      maxUses: 10,
      createdById: admin.id,
    },
  });

  if (concertId) {
    await prisma.promoCode.upsert({
      where: { code: 'VIP15' },
      update: {},
      create: {
        code: 'VIP15',
        eventId: concertId,
        discountType: DiscountType.FIXED,
        discountValue: 1500,
        maxUses: 5,
        createdById: organizer.id,
      },
    });
  }

  console.log('Seeded users, events, tiers, and promo codes successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
