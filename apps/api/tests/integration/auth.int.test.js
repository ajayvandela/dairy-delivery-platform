import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { hasDb, resetDb, closeDb, createRider, createCustomer } from './helpers.js';
import { query } from '../../src/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();

describe.skipIf(!hasDb)('auth and internal endpoints', () => {
  beforeEach(resetDb);
  afterAll(async () => { if (hasDb) await closeDb(); });

  it('rejects an invalid phone number', async () => {
    const res = await request(app).post('/auth/otp/request').send({ phone: '12345' });
    expect(res.status).toBe(400);
  });

  it('rejects a wrong OTP', async () => {
    const res = await request(app).post('/auth/otp/verify').send({ phone: '9876543210', otp: '000000' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('invalid_otp');
  });

  it('a new number signs up as a consumer who needs onboarding', async () => {
    const res = await request(app).post('/auth/otp/verify').send({ phone: '+91 98765 43210', otp: '123456' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ user: { role: 'consumer', phone: '9876543210' }, needsOnboarding: true });

    const me = await request(app).get('/auth/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.body.user.phone).toBe('9876543210');
  });

  it('an existing customer signs in without onboarding', async () => {
    const c = await createCustomer();
    const res = await request(app).post('/auth/otp/verify').send({ phone: c.phone, otp: '123456' });
    expect(res.body).toMatchObject({ user: { id: c.id }, needsOnboarding: false });
  });

  it('a rider signs in with OTP and gets the rider role', async () => {
    const r = await createRider();
    const res = await request(app).post('/auth/otp/verify').send({ phone: r.phone, otp: '123456' });
    expect(res.body.user.role).toBe('rider');
  });

  it('admin signs in with email and password', async () => {
    await query(`INSERT INTO users (role, name, email, password_hash) VALUES ('admin', 'Admin', 'admin@test.dev', $1)`, [
      await bcrypt.hash('secret123', 4),
    ]);
    const bad = await request(app).post('/auth/admin/login').send({ email: 'admin@test.dev', password: 'nope' });
    expect(bad.status).toBe(401);
    const ok = await request(app).post('/auth/admin/login').send({ email: 'ADMIN@test.dev', password: 'secret123' });
    expect(ok.body.user.role).toBe('admin');
  });

  it('rejects requests without a valid token', async () => {
    expect((await request(app).get('/auth/me')).status).toBe(401);
    expect((await request(app).get('/auth/me').set('Authorization', 'Bearer junk')).status).toBe(401);
  });

  it('the cron tick needs the secret', async () => {
    expect((await request(app).post('/internal/tick')).status).toBe(401);
    const res = await request(app).post('/internal/tick').set('x-tick-secret', process.env.TICK_SECRET);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('health check works and unknown routes are 404', async () => {
    expect((await request(app).get('/health')).body.ok).toBe(true);
    expect((await request(app).get('/health/db')).body.database).toBe('reachable');
    expect((await request(app).get('/nope')).status).toBe(404);
  });
});
