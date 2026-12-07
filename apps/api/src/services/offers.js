// Loading offer state from the database and recording offer use.
import { canUseOffer } from '../domain/offers.js';
import { conflict } from '../errors.js';

// Offers of the given types, each with total_uses across all customers.
export async function loadOffers(db, types) {
  const { rows } = await db.query(
    `SELECT o.*, (SELECT count(*) FROM offer_redemptions r WHERE r.offer_id = o.id) AS total_uses
       FROM offers o
      WHERE o.type = ANY($1)
      ORDER BY o.created_at`,
    [types],
  );
  return rows;
}

// What the offer rules need to know about a customer.
export async function loadCustomerOfferCtx(db, customerId) {
  const paid = await db.query(
    `SELECT EXISTS (SELECT 1 FROM deliveries WHERE customer_id = $1 AND status = 'delivered') AS has_paid`,
    [customerId],
  );
  const uses = await db.query(
    'SELECT offer_id, count(*) AS n FROM offer_redemptions WHERE customer_id = $1 GROUP BY offer_id',
    [customerId],
  );
  return {
    hasPaidDelivery: paid.rows[0].has_paid,
    usesByOffer: Object.fromEntries(uses.rows.map((r) => [r.offer_id, r.n])),
  };
}

// Records one use of an offer. Must run inside a transaction.
// usage_number = previous uses + 1, and UNIQUE(offer_id, customer_id, usage_number) makes two
// racing requests collide in the database instead of both succeeding.
export async function redeemOffer(client, offer, customerId, { paymentId = null, subscriptionId = null, discountPaise = 0 }, now) {
  const ctx = await loadCustomerOfferCtx(client, customerId);
  const check = canUseOffer(offer, ctx, now);
  if (!check.ok) throw conflict('offer_unavailable', `Offer cannot be used: ${check.reason}`, { reason: check.reason });

  const usageNumber = (ctx.usesByOffer[offer.id] || 0) + 1;
  const { rows } = await client.query(
    `INSERT INTO offer_redemptions (offer_id, customer_id, usage_number, payment_id, subscription_id, discount_paise)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [offer.id, customerId, usageNumber, paymentId, subscriptionId, discountPaise],
  );
  return rows[0];
}
