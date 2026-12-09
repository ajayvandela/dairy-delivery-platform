// Customers for the admin: list with subscriptions and wallet, and manual wallet credit / debit.
import { query, withTx } from '../../db.js';
import { addDays, istDate } from '../../domain/time.js';
import { conflict, notFound } from '../../errors.js';
import { frequencyLabel } from '../plan.js';
import { postLedger, rupees } from '../wallet.js';
import { notify } from '../notifications.js';

export async function listCustomers({ search = '' } = {}, now = new Date()) {
  const tomorrow = addDays(istDate(now), 1);
  const customers = (await query(
    `SELECT u.id, u.name, u.phone, u.is_active, c.address_line, c.area, c.route_id, c.route_sequence,
            r.name AS route_name, c.wallet_balance_paise, c.empty_bottles_due, c.current_streak, u.created_at
       FROM customers c JOIN users u ON u.id = c.user_id
       LEFT JOIN routes r ON r.id = c.route_id
      WHERE $1 = '' OR u.name ILIKE '%' || $1 || '%' OR u.phone LIKE '%' || $1 || '%' OR c.area ILIKE '%' || $1 || '%'
      ORDER BY u.name`,
    [search.trim()],
  )).rows;

  // Active subscriptions, with the quantity that applies from tomorrow.
  const subs = (await query(
    `SELECT s.customer_id, s.frequency, s.weekdays, p.name, p.unit_label, p.price_paise, p.is_active AS product_active,
            coalesce((SELECT q.quantity FROM subscription_quantity_changes q
                       WHERE q.subscription_id = s.id AND q.effective_from <= $2
                       ORDER BY q.effective_from DESC LIMIT 1), s.quantity) AS quantity
       FROM subscriptions s JOIN products p ON p.id = s.product_id
      WHERE s.customer_id = ANY($1) AND s.status = 'active' AND (s.end_date IS NULL OR s.end_date >= $2)
      ORDER BY p.category, p.name`,
    [customers.map((c) => c.id), tomorrow],
  )).rows;

  return customers.map((c) => ({
    ...c,
    subscriptions: subs.filter((s) => s.customer_id === c.id).map((s) => ({
      name: s.name, unit_label: s.unit_label, quantity: s.quantity, frequency: frequencyLabel(s),
      daily_value_paise: s.price_paise * s.quantity, product_active: s.product_active,
    })),
  }));
}

// Manual credit or debit. The reason is required (and stored on the ledger line).
// idempotencyKey comes from the admin screen, one per form, so a double-click or a retried
// request records the adjustment once.
export async function adjustWallet(customerId, { direction, amountPaise, reason, idempotencyKey }, adminId) {
  return withTx(async (client) => {
    const c = (await client.query('SELECT wallet_balance_paise FROM customers WHERE user_id = $1 FOR UPDATE', [customerId])).rows[0];
    if (!c) throw notFound('Customer not found');

    const key = `admin:${idempotencyKey}`;
    const existing = (await client.query('SELECT * FROM wallet_transactions WHERE idempotency_key = $1', [key])).rows[0];
    if (existing) return { entry: existing, balance_paise: existing.balance_after_paise, duplicate: true };

    if (direction === 'debit' && c.wallet_balance_paise - amountPaise < 0) {
      throw conflict('insufficient_balance', `The balance is ${rupees(c.wallet_balance_paise)}; a debit can't take it below zero`);
    }
    const credit = direction === 'credit';
    const { entry } = await postLedger(client, {
      customerId,
      type: credit ? 'admin_credit' : 'admin_debit',
      amountPaise: credit ? amountPaise : -amountPaise,
      idempotencyKey: key,
      description: credit ? 'Credit from Worli Dairy' : 'Adjustment by Worli Dairy',
      reason,
      createdBy: adminId,
    });
    await notify(client, customerId, {
      type: credit ? 'admin_credit' : 'admin_debit',
      title: credit ? `${rupees(amountPaise)} added to your wallet` : `${rupees(amountPaise)} adjusted from your wallet`,
      body: reason,
      data: { entryId: entry.id },
    });
    return { entry, balance_paise: entry.balance_after_paise, duplicate: false };
  });
}
