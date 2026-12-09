// Consumer API through HTTP, with the server clock pinned (X-Test-Now).
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { hasDb, resetDb, closeDb, basicWorld, createRider, createRoute, balance } from './helpers.js';
import { query, withTx } from '../../src/db.js';
import { refreshStreak } from '../../src/services/streaks.js';
import { createApp } from '../../src/app.js';
import { signToken } from '../../src/middleware/auth.js';
import { computeOrdersForDate, ensureLocked } from '../../src/services/orders.js';
import { applyRiderAction } from '../../src/services/deliveries.js';
import { createRechargeOrder } from '../../src/services/payments.js';
import { atIst } from '../../src/domain/time.js';

const app = createApp();
const BEFORE_CUTOFF = atIst('2026-12-08', '19:30').toISOString();
const AFTER_CUTOFF = atIst('2026-12-08', '20:05').toISOString();
const TOMORROW = '2026-12-09';
const DAY_AFTER = '2026-12-10';

describe.skipIf(!hasDb)('consumer API', () => {
  let w;
  let auth;
  const api = (method, path, at = BEFORE_CUTOFF) => request(app)[method](path).set('Authorization', auth).set('X-Test-Now', at);

  beforeEach(async () => {
    await resetDb();
    w = await basicWorld({ balancePaise: 50000 });
    auth = `Bearer ${signToken({ id: w.customer.id, role: 'consumer' })}`;
  });
  afterAll(async () => { if (hasDb) await closeDb(); });

  describe('onboarding', () => {
    it('a new customer saves an address and is placed on a route', async () => {
      const user = (await query(`INSERT INTO users (role, name, phone) VALUES ('consumer', 'New customer', '9123456789') RETURNING *`)).rows[0];
      auth = `Bearer ${signToken(user)}`;
      expect((await api('get', '/me/profile')).body.onboarded).toBe(false);

      const res = await api('put', '/me/profile').send({
        name: 'Arjun Mehta', address_line: '22 CMH Road', area: 'Indiranagar', pincode: '560038', delivery_instruction: 'hang_on_gate',
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ name: 'Arjun Mehta', onboarded: true, route_id: w.route.id, delivery_instruction: 'hang_on_gate' });
    });

    it('rejects a bad pincode', async () => {
      const res = await api('put', '/me/profile').send({ pincode: '12' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/6 digits/);
    });
  });

  describe('the 8 PM cutoff', () => {
    it('skip tomorrow before the cutoff: the stop leaves the route/demand at once', async () => {
      const res = await api('post', '/me/skips').send({});
      expect(res.status).toBe(201);
      expect(res.body.date).toBe(TOMORROW);

      const pending = (await computeOrdersForDate({ query }, TOMORROW)).filter((s) => s.status === 'pending');
      expect(pending).toHaveLength(0);
    });

    it('skip tomorrow at 8:05 PM is refused with the next open date (no silent change)', async () => {
      const res = await api('post', '/me/skips', AFTER_CUTOFF).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('date_locked');
      expect(res.body.error.details).toMatchObject({ requestedDate: TOMORROW, nextAvailableDate: DAY_AFTER });

      // The app then asks "skip Thu instead?" and sends that date explicitly.
      const again = await api('post', '/me/skips', AFTER_CUTOFF).send({ date: DAY_AFTER });
      expect(again.status).toBe(201);
    });

    it('skipping a day with no delivery is refused', async () => {
      await query(`UPDATE subscriptions SET frequency = 'alternate_days', start_date = '2026-12-08'`);
      const res = await api('post', '/me/skips').send({ date: TOMORROW });
      expect(res.body.error.code).toBe('nothing_scheduled');
    });

    it('a quantity change after the cutoff applies from the day after tomorrow, and says so', async () => {
      const res = await api('patch', `/me/subscriptions/${w.subscription.id}`, AFTER_CUTOFF).send({ quantity: 3 });
      expect(res.body.effectiveFrom).toBe(DAY_AFTER);
      expect(res.body.message).toMatch(/past today's 8:00 PM cutoff/);

      const [tomorrow] = await computeOrdersForDate({ query }, TOMORROW);
      const [dayAfter] = await computeOrdersForDate({ query }, DAY_AFTER);
      expect(tomorrow.lines[0].quantity).toBe(2);
      expect(dayAfter.lines[0].quantity).toBe(3);

      const planRes = await api('get', '/me/plan', AFTER_CUTOFF);
      expect(planRes.body.subscriptions[0]).toMatchObject({ quantity: 2, quantity_from_next_change: { quantity: 3, from: DAY_AFTER } });
    });

    it('a vacation that starts tomorrow, requested after the cutoff, starts the day after', async () => {
      const res = await api('post', '/me/vacations', AFTER_CUTOFF).send({ start_date: TOMORROW, end_date: '2026-12-12' });
      expect(res.status).toBe(201);
      expect(res.body.effectiveFrom).toBe(DAY_AFTER);
      expect(res.body.message).toMatch(/cutoff/);
    });

    it('an add-on for tomorrow joins tomorrow\'s order', async () => {
      const res = await api('post', '/me/addons').send({ product_id: w.curd.id, quantity: 1 });
      expect(res.status).toBe(201);
      const [stop] = await computeOrdersForDate({ query }, TOMORROW);
      expect(stop.lines.map((l) => l.source)).toEqual(['subscription', 'addon']);
      expect(stop.payable_paise).toBe(6000 + 4000);
    });
  });

  describe('subscriptions', () => {
    it('a new subscriber joins the intro offer automatically', async () => {
      await query(
        `INSERT INTO offers (name, type, eligibility, intro_days, intro_unit_price_paise, intro_category, starts_at)
         VALUES ('First week at ₹1', 'intro_price', 'new_customers', 7, 100, 'milk', '2026-12-01')`,
      );
      await query('DELETE FROM subscriptions');
      const res = await api('post', '/me/subscriptions').send({ product_id: w.milk.id, quantity: 2, frequency: 'daily' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ effectiveFrom: TOMORROW, introOffer: { days: 7 } });

      const [stop] = await computeOrdersForDate({ query }, TOMORROW);
      expect(stop.payable_paise).toBe(200); // 2 × ₹1
    });

    it('starts on the chosen date; a date before the first open day moves to it, and says why', async () => {
      await query('DELETE FROM subscriptions');
      const later = await api('post', '/me/subscriptions', AFTER_CUTOFF)
        .send({ product_id: w.milk.id, quantity: 1, frequency: 'daily', start_date: '2026-12-14' });
      expect(later.status).toBe(201);
      expect(later.body).toMatchObject({ effectiveFrom: '2026-12-14', message: 'Your subscription starts Mon, 14 Dec.' });

      // Tomorrow is locked after 8 PM, so a start of tomorrow moves to the day after.
      const early = await api('post', '/me/subscriptions', AFTER_CUTOFF)
        .send({ product_id: w.curd.id, quantity: 1, frequency: 'daily', start_date: TOMORROW });
      expect(early.status).toBe(201);
      expect(early.body.effectiveFrom).toBe(DAY_AFTER);
      expect(early.body.message).toMatch(/cutoff/);
    });

    it('refuses a second subscription to the same product', async () => {
      const res = await api('post', '/me/subscriptions').send({ product_id: w.milk.id, quantity: 1, frequency: 'daily' });
      expect(res.status).toBe(409);
    });

    it('needs weekdays for a weekday plan', async () => {
      const res = await api('post', '/me/subscriptions').send({ product_id: w.curd.id, quantity: 1, frequency: 'weekdays' });
      expect(res.status).toBe(400);
    });

    it('cancelling after the cutoff keeps tomorrow (already locked)', async () => {
      const res = await api('delete', `/me/subscriptions/${w.subscription.id}`, AFTER_CUTOFF);
      expect(res.body.message).toMatch(/last delivery is Wed, 9 Dec/);
    });
  });

  describe('home, calendar, wallet', () => {
    it('home shows the next delivery and a low-balance warning', async () => {
      await query('UPDATE customers SET wallet_balance_paise = 6000 WHERE user_id = $1', [w.customer.id]);
      const res = await api('get', '/me/home');
      expect(res.body.next_delivery).toMatchObject({ date: TOMORROW, payable_paise: 6000, locked: false });
      expect(res.body.wallet).toMatchObject({ days_covered: 1, low_balance: true });
      expect(res.body.wallet.warning).toMatch(/covers only 1 more delivery day/);
    });

    it('the calendar shows past outcomes and future scheduled days', async () => {
      await ensureLocked('2026-12-08', atIst('2026-12-07', '20:00'));
      const d = (await query('SELECT id FROM deliveries WHERE delivery_date = $1', ['2026-12-08'])).rows[0];
      await applyRiderAction(w.rider.id, { client_action_id: crypto.randomUUID(), delivery_id: d.id, type: 'mark_delivered' }, atIst('2026-12-08', '06:00'));
      await api('post', '/me/skips').send({ date: '2026-12-11' });

      const res = await api('get', '/me/calendar?month=2026-12');
      const byDate = Object.fromEntries(res.body.days.map((x) => [x.date, x]));
      expect(byDate['2026-12-08']).toMatchObject({ status: 'delivered', locked: true });
      expect(byDate[TOMORROW]).toMatchObject({ status: 'scheduled', locked: false });
      expect(byDate['2026-12-11']).toMatchObject({ status: 'skipped', reason: 'skip' });
    });

    it('wallet and statement list every movement', async () => {
      await ensureLocked('2026-12-08', atIst('2026-12-07', '20:00'));
      const d = (await query('SELECT id FROM deliveries WHERE delivery_date = $1', ['2026-12-08'])).rows[0];
      await applyRiderAction(w.rider.id, { client_action_id: crypto.randomUUID(), delivery_id: d.id, type: 'mark_delivered' }, atIst('2026-12-08', '06:00'));

      const wallet = await api('get', '/me/wallet');
      expect(wallet.body.balance_paise).toBe(44000);
      expect(wallet.body.entries[0]).toMatchObject({ type: 'delivery_charge', amount_paise: -6000, label: 'Delivery' });
      // A real number, not a numeric string (SQL sum() of bigint returns numeric).
      expect(wallet.body.total_saved_paise).toBe(0);

      const statement = await api('get', '/me/statement?month=2026-12');
      expect(statement.body).toMatchObject({ opening_balance_paise: 0, closing_balance_paise: 44000, totals: { deliveries_paise: 6000, deliveries_count: 1 } });
    });

    it('another customer cannot touch my subscription', async () => {
      const other = (await query(`INSERT INTO users (role, name, phone) VALUES ('consumer', 'X', '9111111111') RETURNING *`)).rows[0];
      auth = `Bearer ${signToken(other)}`;
      const res = await api('patch', `/me/subscriptions/${w.subscription.id}`).send({ quantity: 5 });
      expect(res.status).toBe(404);
    });

    it('riders cannot call consumer endpoints', async () => {
      const rider = await createRider();
      await createRoute(rider.id, 'Other');
      auth = `Bearer ${signToken(rider)}`;
      expect((await api('get', '/me/home')).status).toBe(403);
    });
  });

  describe('payment routes', () => {
    const sign = (orderId, paymentId) => crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');

    async function order(amount = 200000) {
      await query(
        `INSERT INTO offers (name, type, min_recharge_paise, bonus_paise, per_customer_limit, starts_at)
         VALUES ('₹100 bonus', 'recharge_bonus', 200000, 10000, 1, '2026-12-01')`,
      );
      const r = await createRechargeOrder({ query }, w.customer.id, amount, new Date(BEFORE_CUTOFF), async () => ({ id: `order_${crypto.randomUUID()}` }));
      return r.payment;
    }

    it('the quote shows the bonus before paying', async () => {
      await order();
      const res = await api('post', '/me/wallet/quote').send({ amount_paise: 200000 });
      expect(res.body).toMatchObject({ bonusPaise: 10000, totalCreditPaise: 210000, offer: { name: '₹100 bonus' } });
    });

    it('verify with a valid signature credits the wallet; a forged one does not', async () => {
      const p = await order();
      const bad = await request(app).post('/payments/verify').send({ razorpay_order_id: p.razorpay_order_id, razorpay_payment_id: 'pay_1', razorpay_signature: 'forged' });
      expect(bad.status).toBe(400);
      expect(await balance(w.customer.id)).toBe(50000);

      const ok = await request(app).post('/payments/verify').send({
        razorpay_order_id: p.razorpay_order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sign(p.razorpay_order_id, 'pay_1'),
      });
      expect(ok.body).toMatchObject({ ok: true, amount_paise: 200000, bonus_paise: 10000 });
      expect(await balance(w.customer.id)).toBe(50000 + 210000);
    });

    it('a webhook after the callback does not credit again', async () => {
      const p = await order();
      await request(app).post('/payments/verify').send({
        razorpay_order_id: p.razorpay_order_id, razorpay_payment_id: 'pay_2', razorpay_signature: sign(p.razorpay_order_id, 'pay_2'),
      });
      const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_2', order_id: p.razorpay_order_id, amount: 200000, method: 'upi' } } } });
      const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
      const res = await request(app).post('/webhooks/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Signature', signature).send(body);
      expect(res.body).toMatchObject({ ok: true, already_credited: true });
      expect(await balance(w.customer.id)).toBe(260000);
    });

    it('the checkout page carries the public key id but never the secret', async () => {
      const p = await order();
      const res = await request(app).get(`/pay/${p.id}`);
      expect(res.status).toBe(200);
      expect(res.text).toContain(process.env.RAZORPAY_KEY_ID);
      expect(res.text).toContain(p.razorpay_order_id);
      expect(res.text).not.toContain(process.env.RAZORPAY_KEY_SECRET);
    });
  });
  describe('streak and rewards', () => {
    const addMilestone = async (days, rewardPaise) => (await query(
      `INSERT INTO milestones (code, name, streak_days, reward_type, reward_paise, badge_icon)
       VALUES ($1, $2, $3, 'wallet_credit', $4, '🥉') RETURNING *`,
      [`streak_${days}`, `${days}-Day Streak`, days, rewardPaise],
    )).rows[0];
    const pastDay = (date, status, failureReason = null) => query(
      `INSERT INTO deliveries (delivery_date, customer_id, route_id, rider_id, status, failure_reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [date, w.customer.id, w.route.id, w.rider.id, status, failureReason],
    );

    it('the rewards screen explains each recent day and which milestones are earned', async () => {
      await addMilestone(2, 2000);
      await addMilestone(30, 4500);
      await pastDay('2026-12-03', 'delivered');
      await pastDay('2026-12-04', 'not_delivered', 'gate_locked');
      await pastDay('2026-12-05', 'delivered');
      await query(
        `INSERT INTO vacation_pauses (customer_id, start_date, end_date) VALUES ($1, '2026-12-06', '2026-12-06')`,
        [w.customer.id],
      );
      await pastDay('2026-12-06', 'skipped');
      await pastDay('2026-12-07', 'delivered');
      await withTx((client) => refreshStreak(client, w.customer.id));

      const res = await api('get', '/me/rewards');
      expect(res.status).toBe(200);
      expect(res.body.streak).toEqual({ current: 2, longest: 2 });
      expect(res.body.history.map((d) => [d.date, d.effect, d.reason])).toEqual([
        // Today (8 Dec) locked lazily and was past the 7 AM lockout: our miss, so it pauses.
        ['2026-12-08', 'pauses', 'Rider missed the delivery window'],
        ['2026-12-07', 'counts', 'Delivered'],
        ['2026-12-06', 'pauses', 'On vacation'],
        ['2026-12-05', 'counts', 'Delivered'],
        ['2026-12-04', 'resets', 'Gate locked'],
        ['2026-12-03', 'counts', 'Delivered'],
      ]);
      expect(res.body.milestones.map((m) => [m.streak_days, m.earned, m.remaining])).toEqual([[2, true, 0], [30, false, 28]]);
      expect(res.body.rewards_earned_paise).toBe(2000);
    });

    it('a new milestone shows as a celebration on home until it is dismissed', async () => {
      await addMilestone(1, 1000);
      await query(`INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'info', 'Other', 'Other news')`, [w.customer.id]);
      await pastDay('2026-12-07', 'delivered');
      await withTx((client) => refreshStreak(client, w.customer.id));

      const home = await api('get', '/me/home');
      expect(home.body.celebration).toMatchObject({ title: '🥉 1-Day Streak!' });

      await api('post', '/me/notifications/read').send({ ids: [home.body.celebration.id] }).expect(200);
      const after = await api('get', '/me/home');
      expect(after.body.celebration).toBeNull();
      // Only the celebration was marked read; the other notification is still unread.
      const list = (await api('get', '/me/notifications')).body.notifications;
      expect(list.find((n) => n.title === 'Other').read_at).toBeNull();
    });

    it('warns that the streak is at risk when the balance cannot pay for the next open day', async () => {
      await query('UPDATE customers SET current_streak = 5, wallet_balance_paise = 1000 WHERE user_id = $1', [w.customer.id]);
      const low = (await api('get', '/me/home')).body.streak;
      expect(low.at_risk).toBe(true);
      expect(low.at_risk_message).toMatch(/before 8:00 PM tonight to keep your 5-day streak/i);

      await query('UPDATE customers SET wallet_balance_paise = 50000 WHERE user_id = $1', [w.customer.id]);
      expect((await api('get', '/me/home')).body.streak.at_risk).toBe(false);

      // No streak to lose: no streak warning (the low-balance banner still covers it).
      await query('UPDATE customers SET current_streak = 0, wallet_balance_paise = 1000 WHERE user_id = $1', [w.customer.id]);
      expect((await api('get', '/me/home')).body.streak.at_risk).toBe(false);
    });
  });
});
