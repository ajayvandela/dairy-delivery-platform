// The wallet ledger. Every money movement is one row in wallet_transactions, and the
// customer's cached balance is updated in the same transaction.
//
// Safety against double charging / double crediting:
//   1. The customer row is locked (SELECT ... FOR UPDATE), so two requests for the same
//      customer run one after the other, never interleaved.
//   2. Every entry has an idempotency key (e.g. "charge:<deliveryId>"). If an entry with that
//      key already exists, we return it and change nothing.
//   3. The UNIQUE constraint on idempotency_key is the last line of defence in the database.
import { applyEntry } from '../domain/wallet.js';
import { notFound } from '../errors.js';

// Must be called with a client that is inside a transaction (see withTx).
export async function postLedger(client, entry) {
  const {
    customerId, type, amountPaise, idempotencyKey, description,
    reason = null, deliveryId = null, paymentId = null, offerId = null,
    milestoneId = null, complaintId = null, createdBy = null,
  } = entry;

  const customer = await client.query(
    'SELECT wallet_balance_paise FROM customers WHERE user_id = $1 FOR UPDATE',
    [customerId],
  );
  if (customer.rowCount === 0) throw notFound('Customer not found');

  const existing = await client.query('SELECT * FROM wallet_transactions WHERE idempotency_key = $1', [idempotencyKey]);
  if (existing.rowCount > 0) return { entry: existing.rows[0], duplicate: true };

  const newBalance = applyEntry(customer.rows[0].wallet_balance_paise, { type, amountPaise, reason });

  // clock_timestamp() (not now()) so entries written in one transaction keep their real order.
  const inserted = await client.query(
    `INSERT INTO wallet_transactions
       (customer_id, type, amount_paise, balance_after_paise, description, reason, idempotency_key,
        delivery_id, payment_id, offer_id, milestone_id, complaint_id, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, clock_timestamp())
     RETURNING *`,
    [customerId, type, amountPaise, newBalance, description, reason, idempotencyKey,
      deliveryId, paymentId, offerId, milestoneId, complaintId, createdBy],
  );
  await client.query('UPDATE customers SET wallet_balance_paise = $2 WHERE user_id = $1', [customerId, newBalance]);

  return { entry: inserted.rows[0], duplicate: false };
}

// "₹1,234.50" style formatting for descriptions and messages.
export function rupees(paise) {
  const value = paise / 100;
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
