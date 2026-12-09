// Consumer endpoints (/me/...). Every handler uses req.now, the server's clock
// (tests can pin it; the phone's clock is never used).
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { parse } from '../validate.js';
import { requireRole } from '../middleware/auth.js';
import { maybeSyncWithClock } from '../services/orders.js';
import * as plan from '../services/plan.js';
import * as customers from '../services/customers.js';
import { quoteRecharge } from '../services/payments.js';
import { getRewards } from '../services/rewards.js';
import { istDate } from '../domain/time.js';

export const router = Router();
router.use(requireRole('consumer'));

// Bring locks and lockouts up to date before reading (cheap, at most once a minute).
router.use(async (req, _res, next) => {
  await maybeSyncWithClock(req.now);
  next();
});

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates look like 2026-12-09');
const id = z.string().uuid();
const quantity = z.coerce.number().int().min(1, 'At least 1').max(10, 'At most 10');
const instruction = z.enum(['ring_bell', 'leave_at_door', 'hang_on_gate', 'call_on_arrival', 'other']);

// ---------- Profile ----------

router.get('/profile', async (req, res) => {
  res.json(await customers.getProfile(req.user.id));
});

router.put('/profile', async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(2, 'Please enter your name').max(80).optional(),
    address_line: z.string().trim().min(5, 'Please enter your full address').max(200).optional(),
    landmark: z.string().trim().max(120).nullish(),
    area: z.string().trim().max(80).nullish(),
    city: z.string().trim().max(60).nullish(),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits').nullish(),
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
    delivery_instruction: instruction.optional(),
    delivery_note: z.string().trim().max(200).nullish(),
  }), req.body);
  res.json(await customers.saveProfile(req.user.id, body));
});

// ---------- Home, calendar ----------

router.get('/home', async (req, res) => {
  res.json(await customers.getHome(req.user.id, req.now));
});

router.get('/calendar', async (req, res) => {
  const month = req.query.month || istDate(req.now).slice(0, 7);
  res.json(await customers.getCalendar(req.user.id, String(month), req.now));
});

// ---------- Plan ----------

router.get('/plan', async (req, res) => {
  res.json(await plan.getPlan(req.user.id, req.now));
});

router.post('/subscriptions', async (req, res) => {
  const body = parse(z.object({
    product_id: id,
    quantity,
    frequency: z.enum(['daily', 'alternate_days', 'weekdays']),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1, 'Pick at least one day').max(7).optional(),
    start_date: date.optional(),
  }).refine((b) => b.frequency !== 'weekdays' || b.weekdays?.length, { message: 'Pick at least one day', path: ['weekdays'] }), req.body);
  res.status(201).json(await plan.createSubscription(req.user.id, body, req.now));
});

router.patch('/subscriptions/:id', async (req, res) => {
  const { quantity: qty } = parse(z.object({ quantity }), req.body);
  res.json(await plan.changeQuantity(req.user.id, parse(id, req.params.id), qty, req.now));
});

router.delete('/subscriptions/:id', async (req, res) => {
  res.json(await plan.cancelSubscription(req.user.id, parse(id, req.params.id), req.now));
});

router.post('/skips', async (req, res) => {
  const body = parse(z.object({ date: date.optional() }), req.body || {});
  res.status(201).json(await plan.skipDate(req.user.id, body.date, req.now));
});

router.delete('/skips/:date', async (req, res) => {
  res.json(await plan.unskipDate(req.user.id, parse(date, req.params.date), req.now));
});

router.post('/vacations', async (req, res) => {
  const body = parse(z.object({ start_date: date, end_date: date }), req.body);
  res.status(201).json(await plan.addVacation(req.user.id, body, req.now));
});

router.delete('/vacations/:id', async (req, res) => {
  res.json(await plan.cancelVacation(req.user.id, parse(id, req.params.id), req.now));
});

router.post('/addons', async (req, res) => {
  const body = parse(z.object({ product_id: id, quantity, date: date.optional() }), req.body);
  res.status(201).json(await plan.addAddon(req.user.id, body, req.now));
});

router.delete('/addons/:id', async (req, res) => {
  res.json(await plan.cancelAddon(req.user.id, parse(id, req.params.id), req.now));
});

// ---------- Wallet, offers, notifications ----------

router.get('/wallet', async (req, res) => {
  res.json(await customers.getWallet(req.user.id));
});

router.post('/wallet/quote', async (req, res) => {
  const { amount_paise: amount } = parse(z.object({ amount_paise: z.number().int().positive() }), req.body);
  res.json(await quoteRecharge({ query }, req.user.id, amount, req.now));
});

router.get('/statement', async (req, res) => {
  const month = req.query.month || istDate(req.now).slice(0, 7);
  res.json(await customers.getStatement(req.user.id, String(month)));
});

router.get('/offers', async (req, res) => {
  res.json(await customers.getOffers(req.user.id, req.now));
});

router.get('/notifications', async (req, res) => {
  res.json({ notifications: await customers.getNotifications(req.user.id) });
});

// Body { ids: [...] } marks just those; an empty body marks everything read.
router.post('/notifications/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().uuid()).max(50).default([]) }), req.body ?? {});
  await customers.markNotificationsRead(req.user.id, ids);
  res.json({ ok: true });
});

// ---------- Rewards ----------

router.get('/rewards', async (req, res) => {
  res.json(await getRewards(req.user.id, req.now));
});
