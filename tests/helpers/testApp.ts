import bcrypt from 'bcrypt';
import { Role } from '@prisma/client';
import prisma from '../../src/app/shared/prisma';
import { jwtHelpers } from '../../src/app/helpers/jwtHelpers';
import config from '../../src/app/config';

export async function resetDatabase() {
  await prisma.booking.deleteMany();
  await prisma.promoCode.deleteMany();
  await prisma.ticketTier.deleteMany();
  await prisma.event.deleteMany();
  await prisma.user.deleteMany();
}

export async function createTestUser(params: {
  name?: string;
  email: string;
  password?: string;
  role?: Role;
}) {
  const passwordHash = await bcrypt.hash(params.password ?? 'Password123!', 4);
  const user = await prisma.user.create({
    data: {
      name: params.name ?? 'Test User',
      email: params.email,
      password: passwordHash,
      role: params.role ?? Role.BUYER,
    },
  });

  const token = jwtHelpers.createToken(
    { id: user.id, email: user.email, role: user.role, tokenType: 'access' },
    config.jwt_access_secret,
    config.jwt_access_expires_in,
  );

  return { user, token };
}
