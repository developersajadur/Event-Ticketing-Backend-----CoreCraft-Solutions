import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';
import { createTestUser, resetDatabase } from './helpers/testApp';

describe('Auth & User API (Access + Refresh Tokens)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  it('registers a new user as BUYER and returns accessToken + httpOnly refreshToken cookie', async () => {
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
    expect(res.body.data.accessToken).toBeTruthy();

    const cookies = res.headers['set-cookie'] as unknown as
      string[] | undefined;
    expect(
      cookies?.some(
        (c) => c.startsWith('refreshToken=') && c.includes('HttpOnly'),
      ),
    ).toBe(true);
  });

  it('logs in, refreshes access token via refreshToken cookie, and prevents cross-token misuse', async () => {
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

    const agent = request.agent(app);
    const okRes = await agent.post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'Secret123!',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.accessToken).toBeTruthy();
    expect(okRes.body.data.user.role).toBe(Role.BUYER);

    const refreshCookie = (
      okRes.headers['set-cookie'] as unknown as string[]
    )?.find((c) => c.startsWith('refreshToken='));
    expect(refreshCookie).toBeTruthy();

    // Refresh token cannot be used as access token
    const rawRefresh = refreshCookie!.split(';')[0].split('=')[1];
    const misuseAccess = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${rawRefresh}`);
    expect(misuseAccess.status).toBe(401);

    // Access token cannot be used as refresh token
    const misuseRefresh = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: okRes.body.data.accessToken });
    expect(misuseRefresh.status).toBe(401);

    // Valid refresh via cookie issues a new accessToken
    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();
    expect(refreshRes.body.data.user.email).toBe('bob@example.com');

    // Logout clears refreshToken cookie
    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);
    const postLogoutRefresh = await agent.post('/api/auth/refresh');
    expect(postLogoutRefresh.status).toBe(401);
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
