import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Auth & User API', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  it('registers a new user as BUYER even if role is injected in request body', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Alice Buyer',
      email: 'alice@example.com',
      password: 'Password123!',
      role: 'ADMIN',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('alice@example.com');
    expect(res.body.data.user.role).toBe(Role.BUYER);
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.body.data.token).toBeTruthy();
  });

  it('logs in with valid credentials and returns 401 on wrong password', async () => {
    await createTestUser({
      name: 'Bob Buyer',
      email: 'bob@example.com',
      password: 'Secret123!',
      role: Role.BUYER,
    });

    const badRes = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword!',
    });
    expect(badRes.status).toBe(401);

    const okRes = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'Secret123!',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.token).toBeTruthy();
    expect(okRes.body.data.user.role).toBe(Role.BUYER);
  });

  it('accepts Authorization: Bearer <token> on /api/auth/me and rejects missing token', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const { token, user } = await createTestUser({
      name: 'Carol',
      email: 'carol@example.com',
    });

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.id).toBe(user.id);
    expect(meRes.body.data.password).toBeUndefined();
  });

  it('returns 403 when BUYER hits an ADMIN/ORGANIZER-protected endpoint and 200 on /api/health', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.database).toBe('ok');

    const { token } = await createTestUser({
      email: 'buyer@example.com',
      role: Role.BUYER,
    });

    const forbiddenRes = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${token}`);

    expect(forbiddenRes.status).toBe(403);
  });
});
