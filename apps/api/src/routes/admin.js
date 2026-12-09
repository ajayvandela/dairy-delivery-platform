// Admin endpoints (admin role only). Each handler validates its input and calls a service
// in services/admin/; the business rules live there and in the shared services.
//
//   GET  /admin/dashboard              today's status per route (polled by the admin home)
//   GET  /admin/reports?days=14        daily revenue and not-delivered rate
//   GET  /admin/demand?date=           demand sheet (default: tomorrow); .csv for the export
//   GET/POST/PATCH  /admin/products
//   GET  /admin/customers?search=      POST /admin/customers/:id/wallet (manual credit / debit)
//   GET/POST/PATCH  /admin/riders      GET/POST/PATCH /admin/routes, PUT /admin/routes/:id/stops
//   GET/POST/PATCH  /admin/offers
//   GET/PUT  /admin/settings
import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../validate.js';
import { requireRole } from '../middleware/auth.js';
import { maybeSyncWithClock } from '../services/orders.js';
import { getSettings } from '../services/settings.js';
import { getDailyReport, getTodayStatus } from '../services/admin/dashboard.js';
import { defaultDemandDate, demandCsv, getDemand } from '../services/admin/demand.js';
import { createProduct, listProducts, updateProduct } from '../services/admin/products.js';
import { adjustWallet, listCustomers } from '../services/admin/customers.js';
import {
  createRider, createRoute, listRiders, listRoutes, setRouteStops, updateRider, updateRoute,
} from '../services/admin/riders.js';
import { OFFER_TYPES, createOffer, listOffers, updateOffer } from '../services/admin/offers.js';
import { updateSettings } from '../services/admin/settings.js';

export const router = Router();
router.use(requireRole('admin'));

const id = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like 2026-12-10');
const paise = z.number().int().positive();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 20:00');
const phone = z.string().transform((v) => v.replace(/\D/g, '').slice(-10)).refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit mobile number');

// ---------- Home ----------

router.get('/dashboard', async (req, res) => {
  await maybeSyncWithClock(req.now);
  res.json(await getTodayStatus(req.now));
});

router.get('/reports', async (req, res) => {
  const { days } = parse(z.object({ days: z.coerce.number().int().min(1).max(90).default(14) }), req.query);
  res.json(await getDailyReport(days, req.now));
});

// ---------- Demand ----------

async function demandFor(req) {
  const q = parse(z.object({ date: date.optional() }), req.query);
  await maybeSyncWithClock(req.now); // lock tomorrow first if its cutoff has passed
  return getDemand(q.date || defaultDemandDate(req.now), req.now);
}

router.get('/demand', async (req, res) => {
  res.json(await demandFor(req));
});

router.get('/demand.csv', async (req, res) => {
  const demand = await demandFor(req);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="worli-demand-${demand.date}.csv"`);
  res.send(demandCsv(demand));
});

// ---------- Products ----------

const product = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.enum(['milk', 'curd', 'paneer', 'ghee', 'butter', 'other']),
  unit_label: z.string().trim().min(1).max(30),
  price_paise: paise,
  description: z.string().trim().max(300).nullish(),
  is_returnable_bottle: z.boolean().optional(),
  is_active: z.boolean().optional(),
  sort_order: z.number().int().optional(),
});

router.get('/products', async (_req, res) => {
  res.json({ products: await listProducts() });
});
router.post('/products', async (req, res) => {
  res.status(201).json(await createProduct(parse(product, req.body)));
});
router.patch('/products/:id', async (req, res) => {
  res.json(await updateProduct(parse(id, req.params.id), parse(product.partial(), req.body)));
});

// ---------- Customers ----------

router.get('/customers', async (req, res) => {
  const { search } = parse(z.object({ search: z.string().max(80).default('') }), req.query);
  res.json({ customers: await listCustomers({ search }, req.now) });
});

router.post('/customers/:id/wallet', async (req, res) => {
  const body = parse(z.object({
    direction: z.enum(['credit', 'debit']),
    amount_paise: paise.max(10000000, 'At most ₹1,00,000 at a time'),
    reason: z.string().trim().min(3, 'Please give a reason').max(200),
    idempotency_key: z.string().uuid(),
  }), req.body);
  res.status(201).json(await adjustWallet(parse(id, req.params.id), {
    direction: body.direction, amountPaise: body.amount_paise, reason: body.reason, idempotencyKey: body.idempotency_key,
  }, req.user.id));
});

// ---------- Riders and routes ----------

router.get('/riders', async (_req, res) => {
  res.json({ riders: await listRiders() });
});
router.post('/riders', async (req, res) => {
  res.status(201).json(await createRider(parse(z.object({ name: z.string().trim().min(2).max(80), phone }), req.body)));
});
router.patch('/riders/:id', async (req, res) => {
  const body = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), is_active: z.boolean().optional() }), req.body);
  res.json(await updateRider(parse(id, req.params.id), body));
});

router.get('/routes', async (_req, res) => {
  res.json(await listRoutes());
});
const route = z.object({
  name: z.string().trim().min(2).max(80),
  rider_id: id.nullable().optional(),
  hub_name: z.string().trim().min(2).max(80).optional(),
  is_active: z.boolean().optional(),
});
router.post('/routes', async (req, res) => {
  res.status(201).json(await createRoute(parse(route, req.body)));
});
router.patch('/routes/:id', async (req, res) => {
  res.json(await updateRoute(parse(id, req.params.id), parse(route.partial(), req.body), req.now));
});
router.put('/routes/:id/stops', async (req, res) => {
  const { customer_ids: ids } = parse(z.object({ customer_ids: z.array(id).max(500) }), req.body);
  res.json(await setRouteStops(parse(id, req.params.id), ids, req.now));
});

// ---------- Offers ----------

const isoDateTime = z.string().datetime({ offset: true });
const offer = z.object({
  type: z.enum(OFFER_TYPES),
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().max(300).nullish(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,20}$/, '3 to 20 letters, numbers, - or _').nullish(),
  eligibility: z.enum(['all', 'new_customers', 'existing_customers']).optional(),
  per_customer_limit: z.number().int().min(1).max(100).optional(),
  total_usage_limit: z.number().int().min(1).nullable().optional(),
  starts_at: isoDateTime.optional(),
  ends_at: isoDateTime.nullable().optional(),
  is_active: z.boolean().optional(),
  intro_days: z.number().int().min(1).max(60).optional(),
  intro_unit_price_paise: z.number().int().min(0).optional(),
  intro_category: z.enum(['milk', 'curd', 'paneer', 'ghee', 'butter', 'other']).optional(),
  min_recharge_paise: paise.optional(),
  bonus_paise: paise.optional(),
});
const newOffer = offer.superRefine((o, ctx) => {
  const need = o.type === 'intro_price' ? ['intro_days', 'intro_unit_price_paise'] : ['min_recharge_paise', 'bonus_paise'];
  for (const field of need) if (o[field] === undefined) ctx.addIssue({ code: 'custom', path: [field], message: 'Required for this offer type' });
});

router.get('/offers', async (req, res) => {
  res.json({ offers: await listOffers(req.now) });
});
router.post('/offers', async (req, res) => {
  res.status(201).json(await createOffer(parse(newOffer, req.body), req.user.id));
});
router.patch('/offers/:id', async (req, res) => {
  res.json(await updateOffer(parse(id, req.params.id), parse(offer.partial(), req.body)));
});

// ---------- Settings ----------

router.get('/settings', async (_req, res) => {
  res.json({ settings: await getSettings() });
});
router.put('/settings', async (req, res) => {
  const body = parse(z.object({
    order_cutoff_time: time.optional(),
    rider_lockout_time: time.optional(),
    late_sync_grace_minutes: z.number().int().min(0).max(720).optional(),
    low_balance_warning_days: z.number().int().min(0).max(14).optional(),
  }), req.body);
  res.json(await updateSettings(body, req.now));
});
