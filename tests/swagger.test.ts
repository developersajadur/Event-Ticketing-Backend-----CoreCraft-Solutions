import request from 'supertest';
import app from '../src/app';
import { closeRedis } from '../src/app/jobs/redis';
import prisma from '../src/app/shared/prisma';

describe('Swagger / OpenAPI Documentation', () => {
  afterAll(async () => {
    await closeRedis();
    await prisma.$disconnect();
  });

  it('serves OpenAPI 3.0.3 JSON spec covering core endpoints and bearerAuth', async () => {
    const res = await request(app).get('/api-docs.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.components.securitySchemes.bearerAuth).toBeDefined();

    const paths = Object.keys(res.body.paths);
    expect(paths).toContain('/api/health');
    expect(paths).toContain('/api/auth/register');
    expect(paths).toContain('/api/auth/login');
    expect(paths).toContain('/api/events');
    expect(paths).toContain('/api/events/{id}/cancel');
    expect(paths).toContain('/api/promos');
    expect(paths).toContain('/api/promos/validate');
    expect(paths).toContain('/api/bookings');
    expect(paths).toContain('/api/bookings/{id}/confirm');
    expect(paths).toContain('/api/bookings/{id}/refund');
    expect(paths).toContain('/api/organizer/summary');
  });

  it('serves Swagger UI HTML at /api-docs/', async () => {
    const res = await request(app).get('/api-docs/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Swagger UI');
  });
});
