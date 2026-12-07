// Demo data: 7 products, 1 admin, 2 riders with routes, 21 customers, and 7 days of
// delivery history built through the real services (locking, rider actions, wallet charges),
// so balances, streaks and statements are all consistent.
//
// Dates are relative to "today" in IST, so re-run it to refresh the demo:
//   npm run seed -- --reset
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { pool, query, withTx } from '../src/db.js';
import { addDays, atIst, istDate } from '../src/domain/time.js';
import { ensureLocked, finalizeLockout } from '../src/services/orders.js';
import { applyRiderAction } from '../src/services/deliveries.js';
import { postLedger } from '../src/services/wallet.js';
import { redeemOffer } from '../src/services/offers.js';

if (!process.argv.includes('--reset')) {
  console.error('This deletes ALL data and re-creates the demo. Run: npm run seed -- --reset');
  process.exit(1);
}

// Deterministic randomness, so every seed run produces the same demo.
function makeRandom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = makeRandom(42);
const pick = (list) => list[Math.floor(random() * list.length)];
const jitter = () => (random() - 0.5) * 0.012;

const now = new Date();
const today = istDate(now);
const startDate = addDays(today, -10);

export const LOGINS = {
  admin: { email: 'admin@worlidairy.test', password: 'WorliAdmin@2026' },
  riders: [
    { name: 'Ravi Kumar', phone: '9000000001', route: 'Indiranagar Morning', center: [12.9719, 77.6412] },
    { name: 'Suresh Gowda', phone: '9000000002', route: 'Koramangala Morning', center: [12.9352, 77.6245] },
  ],
  demoConsumer: { name: 'Priya Sharma', phone: '9876543210' },
  newConsumer: { name: 'Arjun Mehta', phone: '9876543211' },
  otp: '123456',
};

const PRODUCTS = [
  { key: 'cow500', name: 'Cow Milk', category: 'milk', unit: '500 ml', price: 3000, bottle: true, desc: 'Fresh A2 cow milk in a returnable glass bottle' },
  { key: 'cow1l', name: 'Cow Milk', category: 'milk', unit: '1 L', price: 5800, bottle: true, desc: 'Fresh A2 cow milk, family size' },
  { key: 'buf500', name: 'Buffalo Milk', category: 'milk', unit: '500 ml', price: 3800, bottle: true, desc: 'Rich, creamy buffalo milk' },
  { key: 'curd', name: 'Fresh Curd', category: 'curd', unit: '400 g', price: 4500, bottle: false, desc: 'Set curd made every evening' },
  { key: 'paneer', name: 'Malai Paneer', category: 'paneer', unit: '200 g', price: 9000, bottle: false, desc: 'Soft paneer, made the same morning' },
  { key: 'ghee', name: 'Desi Ghee', category: 'ghee', unit: '500 ml', price: 42000, bottle: false, desc: 'Slow-cooked bilona ghee' },
  { key: 'butter', name: 'White Butter', category: 'butter', unit: '100 g', price: 6000, bottle: false, desc: 'Unsalted homemade butter' },
];

const NAMES = [
  'Priya Sharma', 'Rahul Verma', 'Ananya Iyer', 'Vikram Rao', 'Sneha Reddy', 'Karthik Nair', 'Divya Menon',
  'Arvind Pillai', 'Meera Joshi', 'Rohan Das', 'Kavya Hegde', 'Siddharth Bose', 'Lakshmi Prasad', 'Aditya Kulkarni',
  'Pooja Shetty', 'Naveen Kumar', 'Shreya Gupta', 'Manoj Patil', 'Ritu Agarwal', 'Neha Kapoor',
];
const AREAS = [
  ['Indiranagar', '560038', ['100 Feet Road', '12th Main', 'CMH Road', 'Defence Colony']],
  ['Koramangala', '560034', ['80 Feet Road', '5th Block', '6th Block', 'Jyoti Nivas College Road']],
];
const INSTRUCTIONS = ['ring_bell', 'leave_at_door', 'hang_on_gate', 'call_on_arrival'];

async function reset() {
  await query(`
    TRUNCATE notifications, push_tokens, customer_milestones, offer_redemptions, wallet_transactions,
             complaints, payments, rider_sync_actions, delivery_items, deliveries, daily_order_locks,
             addon_orders, vacation_pauses, delivery_skips, subscription_quantity_changes, subscriptions,
             milestones, offers, products, customers, routes, users
    RESTART IDENTITY CASCADE`);
  await query(`
    UPDATE app_settings SET order_cutoff_time = '20:00', rider_lockout_time = '07:00', delivery_window_start = '05:00',
           low_balance_warning_days = 2, late_sync_grace_minutes = 120 WHERE id = 1`);
}

async function insertUser(role, name, phone, email = null, passwordHash = null) {
  return (await query(
    `INSERT INTO users (role, name, phone, email, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [role, name, phone, email, passwordHash, atIst(startDate, '09:00')],
  )).rows[0];
}

async function insertCustomer(user, { routeId, sequence, areaIndex, center }) {
  const [area, pincode, streets] = AREAS[areaIndex];
  await query(
    `INSERT INTO customers (user_id, address_line, landmark, area, city, pincode, lat, lng, delivery_instruction,
                            delivery_note, route_id, route_sequence, created_at)
     VALUES ($1, $2, $3, $4, 'Bengaluru', $5, $6, $7, $8, $9, $10, $11, $12)`,
    [user.id, `${10 + Math.floor(random() * 300)}, ${pick(streets)}`, pick(['Near the temple', 'Opposite the park', 'Blue gate', null]),
      area, pincode, center[0] + jitter(), center[1] + jitter(), pick(INSTRUCTIONS),
      random() < 0.3 ? 'Please do not ring before 6 AM' : null, routeId, sequence, atIst(startDate, '09:00')],
  );
}

async function subscribe(customerId, productId, quantity, frequency, weekdays = null, start = startDate) {
  return (await query(
    `INSERT INTO subscriptions (customer_id, product_id, quantity, frequency, weekdays, start_date)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [customerId, productId, quantity, frequency, weekdays, start],
  )).rows[0];
}

async function recharge(customerId, amountPaise) {
  await withTx((client) => postLedger(client, {
    customerId, type: 'recharge', amountPaise, idempotencyKey: `seed:recharge:${customerId}`,
    description: 'Wallet recharge (UPI)',
  }));
}

async function main() {
  console.log(`Seeding demo data for ${today} (IST)...`);
  await reset();

  // Catalogue
  const products = {};
  for (const [i, p] of PRODUCTS.entries()) {
    products[p.key] = (await query(
      `INSERT INTO products (name, category, unit_label, price_paise, description, is_returnable_bottle, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [p.name, p.category, p.unit, p.price, p.desc, p.bottle, i],
    )).rows[0];
  }

  // Offers and milestones
  const offerStart = atIst(addDays(today, -30), '00:00');
  const intro = (await query(
    `INSERT INTO offers (code, name, description, type, eligibility, intro_days, intro_unit_price_paise, intro_category,
                         per_customer_limit, starts_at)
     VALUES ('FIRSTWEEK', 'First week at ₹1', 'Your first 7 days of milk at just ₹1 per bottle', 'intro_price',
             'new_customers', 7, 100, 'milk', 1, $1) RETURNING *`,
    [offerStart],
  )).rows[0];
  await query(
    `INSERT INTO offers (code, name, description, type, min_recharge_paise, bonus_paise, per_customer_limit, starts_at)
     VALUES ('BONUS100', '₹100 bonus on ₹2,000', 'Recharge ₹2,000 or more and get ₹100 extra', 'recharge_bonus', 200000, 10000, 1, $1),
            ('BONUS300', '₹300 bonus on ₹5,000', 'Recharge ₹5,000 or more and get ₹300 extra', 'recharge_bonus', 500000, 30000, 1, $1)`,
    [offerStart],
  );
  await query(`
    INSERT INTO milestones (code, name, streak_days, reward_type, reward_paise, badge_icon) VALUES
      ('streak_7', '7-Day Streak', 7, 'wallet_credit', 2000, '🥉'),
      ('streak_30', '30-Day Streak: Free Curd', 30, 'wallet_credit', 4500, '🥈'),
      ('streak_90', '90-Day Streak', 90, 'wallet_credit', 10000, '🥇')`);

  // People
  await insertUser('admin', 'Operations Admin', null, LOGINS.admin.email, await bcrypt.hash(LOGINS.admin.password, 10));
  const routes = [];
  for (const r of LOGINS.riders) {
    const rider = await insertUser('rider', r.name, r.phone);
    const route = (await query('INSERT INTO routes (name, rider_id, hub_name) VALUES ($1, $2, $3) RETURNING *', [r.route, rider.id, 'Worli Dairy Hub, Domlur'])).rows[0];
    routes.push({ ...route, rider, center: r.center });
  }

  const customers = [];
  for (const [i, name] of NAMES.entries()) {
    const routeIndex = i % 2;
    const phone = i === 0 ? LOGINS.demoConsumer.phone : `98450${String(100000 + i).slice(1)}`;
    const user = await insertUser('consumer', name, phone);
    await insertCustomer(user, { routeId: routes[routeIndex].id, sequence: Math.floor(i / 2) + 1, areaIndex: routeIndex, center: routes[routeIndex].center });
    customers.push(user);
  }
  const demo = customers[0];
  const lowBalance = customers[10]; // Kavya: will run out of money (shows the insufficient-balance skip)
  const introCustomer = customers[19]; // Neha: joined 3 days ago on the ₹1 intro offer

  // New consumer with a profile but no subscription.
  const fresh = await insertUser('consumer', LOGINS.newConsumer.name, LOGINS.newConsumer.phone);
  await insertCustomer(fresh, { routeId: routes[0].id, sequence: 50, areaIndex: 0, center: routes[0].center });

  // Subscriptions
  await subscribe(demo.id, products.cow500.id, 2, 'daily');
  await subscribe(demo.id, products.curd.id, 1, 'weekdays', [1, 3, 5]);
  for (const c of customers.slice(1, 19)) {
    const milk = pick([products.cow500, products.cow500, products.cow1l, products.buf500]);
    const frequency = pick(['daily', 'daily', 'daily', 'alternate_days', 'weekdays']);
    await subscribe(c.id, milk.id, milk.unit_label === '1 L' ? 1 : pick([1, 2]), frequency, frequency === 'weekdays' ? [1, 2, 3, 4, 5, 6] : null);
    if (random() < 0.35) await subscribe(c.id, products.curd.id, 1, 'alternate_days');
    if (random() < 0.15) await subscribe(c.id, products.paneer.id, 1, 'weekdays', [7]);
  }
  const introSub = await subscribe(introCustomer.id, products.cow500.id, 2, 'daily', null, addDays(today, -3));
  await withTx((client) => redeemOffer(client, intro, introCustomer.id, { subscriptionId: introSub.id }, atIst(addDays(today, -4), '18:00')));

  // Opening wallet balances
  for (const c of customers) {
    let amount = 500000;
    if (c.id === demo.id) amount = 250000;
    if (c.id === lowBalance.id) amount = 50000;
    if (c.id === introCustomer.id) amount = 100000;
    await recharge(c.id, amount);
  }

  // A skip and a vacation in the history (and one stop the rider never reached).
  await query('INSERT INTO delivery_skips (customer_id, skip_date) VALUES ($1, $2)', [customers[5].id, addDays(today, -4)]);
  await query('INSERT INTO vacation_pauses (customer_id, start_date, end_date) VALUES ($1, $2, $3)', [customers[8].id, addDays(today, -3), addDays(today, -2)]);
  const missedStop = { customerId: customers[12].id, date: addDays(today, -2) };

  // Seven days of history, run through the real lock -> deliver -> lockout flow.
  for (let back = 7; back >= 1; back -= 1) {
    const day = addDays(today, -back);
    await ensureLocked(day, atIst(addDays(day, -1), '20:00'));

    const stops = (await query(
      `SELECT d.*, c.lat, c.lng FROM deliveries d JOIN customers c ON c.user_id = d.customer_id
        WHERE d.delivery_date = $1 AND d.status = 'pending' ORDER BY d.route_id, d.route_sequence`,
      [day],
    )).rows;

    for (const stop of stops) {
      if (stop.customer_id === missedStop.customerId && day === missedStop.date) continue;
      const minute = 5 * 60 + 5 + stop.route_sequence * 5 + Math.floor(random() * 4);
      const tappedAt = atIst(day, `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`);
      const failed = stop.customer_id !== demo.id && random() < 0.04;

      await applyRiderAction(stop.rider_id, {
        client_action_id: randomUUID(),
        delivery_id: stop.id,
        type: failed ? 'mark_not_delivered' : 'mark_delivered',
        payload: failed
          ? { reason: pick(['customer_unavailable', 'gate_locked']), lat: stop.lat, lng: stop.lng }
          : { lat: stop.lat + jitter() / 20, lng: stop.lng + jitter() / 20, accuracy: 8, bottles_collected: Math.floor(random() * 3) },
        client_recorded_at: tappedAt.toISOString(),
        client_sent_at: tappedAt.toISOString(),
        client_elapsed_ms: 0,
      }, tappedAt);
    }
    await finalizeLockout(day, atIst(day, '07:00'));
  }

  // Lock today (the rider's route) and tomorrow too if we are past tonight's cutoff.
  await ensureLocked(today, now);
  await ensureLocked(addDays(today, 1), now);

  // History was written "now"; move timestamps to when things actually happened.
  await query(`UPDATE wallet_transactions SET created_at = $1 WHERE idempotency_key LIKE 'seed:recharge:%'`, [atIst(addDays(today, -8), '09:00')]);
  await query(`
    UPDATE wallet_transactions w SET created_at = d.delivered_at
      FROM deliveries d WHERE w.delivery_id = d.id AND d.delivered_at IS NOT NULL`);
  await query(`
    UPDATE notifications n SET created_at = COALESCE(d.delivered_at, d.synced_at, (d.delivery_date + time '07:00') AT TIME ZONE 'Asia/Kolkata')
      FROM deliveries d WHERE n.data->>'deliveryId' = d.id::text`);
  await query(`
    UPDATE customer_milestones m SET achieved_at = x.at
      FROM (SELECT customer_id, max(delivered_at) + interval '1 second' AS at FROM deliveries
             WHERE status = 'delivered' AND delivery_date < $1 GROUP BY customer_id) x
     WHERE m.customer_id = x.customer_id`, [today]);
  await query(`
    UPDATE wallet_transactions w SET created_at = m.achieved_at
      FROM customer_milestones m WHERE w.milestone_id = m.milestone_id AND w.customer_id = m.customer_id`);
  await query(`
    UPDATE notifications n SET created_at = m.achieved_at
      FROM customer_milestones m WHERE n.type = 'milestone' AND n.user_id = m.customer_id`);

  const summary = (await query(`
    SELECT (SELECT count(*) FROM products) AS products,
           (SELECT count(*) FROM customers) AS customers,
           (SELECT count(*) FROM users WHERE role = 'rider') AS riders,
           (SELECT count(*) FROM deliveries WHERE delivery_date < $1) AS history_deliveries,
           (SELECT count(*) FROM deliveries WHERE delivery_date = $1 AND status = 'pending') AS todays_stops,
           (SELECT current_streak FROM customers WHERE user_id = $2) AS demo_streak,
           (SELECT wallet_balance_paise FROM customers WHERE user_id = $2) AS demo_balance`, [today, demo.id])).rows[0];

  console.log('\nDone.', summary);
  console.log(`
Logins (OTP for every phone login: ${LOGINS.otp})
  Consumer (active, streak, history): ${LOGINS.demoConsumer.phone}
  Consumer (new, no subscription):    ${LOGINS.newConsumer.phone}
  Rider (route for today):            ${LOGINS.riders[0].phone}  /  ${LOGINS.riders[1].phone}
  Admin:                              ${LOGINS.admin.email} / ${LOGINS.admin.password}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
