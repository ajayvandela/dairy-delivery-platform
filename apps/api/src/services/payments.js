// Razorpay test-mode recharges.
//
// Flow: the app asks us for an order -> we create it on Razorpay (the secret stays on the server)
// -> the customer pays on our hosted checkout page -> Razorpay returns a signature, and later
// also sends a webhook -> we verify the signature, and only then credit the wallet.
//
// The checkout callback and the webhook both call creditPayment(). Whichever arrives first
// credits the wallet; the other (and any repeat) finds the payment already 'paid' and does nothing.
import crypto from 'node:crypto';
import { withTx } from '../db.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../errors.js';
import { rechargeBonus, canUseOffer } from '../domain/offers.js';
import { loadOffers, loadCustomerOfferCtx, redeemOffer } from './offers.js';
import { postLedger, rupees } from './wallet.js';
import { notify } from './notifications.js';

export const MIN_RECHARGE_PAISE = 10000; // ₹100
export const MAX_RECHARGE_PAISE = 2000000; // ₹20,000

function hmacHex(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Checkout callback: signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret)
export function isValidCheckoutSignature({ orderId, paymentId, signature }, secret = config.RAZORPAY_KEY_SECRET) {
  if (!secret || !orderId || !paymentId || !signature) return false;
  return safeEqual(hmacHex(secret, `${orderId}|${paymentId}`), signature);
}

// Webhook: signature = HMAC_SHA256(raw request body, webhook_secret)
export function isValidWebhookSignature(rawBody, signature, secret = config.RAZORPAY_WEBHOOK_SECRET) {
  if (!secret || !rawBody || !signature) return false;
  return safeEqual(hmacHex(secret, rawBody), signature);
}

// The bonus a customer would get for this amount, shown before they pay.
export async function quoteRecharge(db, customerId, amountPaise, now = new Date()) {
  const offers = await loadOffers(db, ['recharge_bonus']);
  const ctx = await loadCustomerOfferCtx(db, customerId);
  const best = rechargeBonus(offers, amountPaise, ctx, now);
  return {
    amountPaise,
    bonusPaise: best?.bonusPaise ?? 0,
    offer: best ? { id: best.offer.id, name: best.offer.name, description: best.offer.description } : null,
    totalCreditPaise: amountPaise + (best?.bonusPaise ?? 0),
  };
}

// Calls Razorpay's Orders API with our secret (server-side only).
async function createRazorpayOrder(amountPaise, receipt) {
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) {
    throw badRequest('Payments are not configured yet (missing Razorpay test keys)');
  }
  const auth = Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
  });
  if (!res.ok) throw new Error(`Razorpay order creation failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function createRechargeOrder(db, customerId, amountPaise, now = new Date(), createOrder = createRazorpayOrder) {
  if (!Number.isInteger(amountPaise) || amountPaise < MIN_RECHARGE_PAISE || amountPaise > MAX_RECHARGE_PAISE) {
    throw badRequest(`Recharge must be between ${rupees(MIN_RECHARGE_PAISE)} and ${rupees(MAX_RECHARGE_PAISE)}`);
  }
  const quote = await quoteRecharge(db, customerId, amountPaise, now);
  const receipt = `rch_${Date.now()}_${customerId.slice(0, 8)}`;
  const order = await createOrder(amountPaise, receipt);

  const { rows } = await db.query(
    `INSERT INTO payments (customer_id, razorpay_order_id, amount_paise, offer_id, bonus_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [customerId, order.id, amountPaise, quote.offer?.id ?? null, quote.bonusPaise],
  );
  return { payment: rows[0], quote };
}

// Credits a verified payment exactly once. `via` is 'checkout_signature' or 'webhook'.
export async function creditPayment({ razorpayOrderId, razorpayPaymentId, amountPaise = null, method = null, via, rawEvent = null }, now = new Date()) {
  return withTx(async (client) => {
    const payment = (await client.query('SELECT * FROM payments WHERE razorpay_order_id = $1 FOR UPDATE', [razorpayOrderId])).rows[0];
    if (!payment) throw notFound('Payment order not found');
    if (payment.status === 'paid') return { payment, alreadyCredited: true, bonusPaise: payment.bonus_paise };
    if (amountPaise != null && Number(amountPaise) !== payment.amount_paise) {
      throw badRequest('Paid amount does not match the order amount');
    }

    await postLedger(client, {
      customerId: payment.customer_id,
      type: 'recharge',
      amountPaise: payment.amount_paise,
      idempotencyKey: `recharge:${razorpayPaymentId}`,
      description: 'Wallet recharge (Razorpay)',
      paymentId: payment.id,
    });

    // The bonus promised in the quote is re-checked now: the usage limit may have been hit
    // by another payment in the meantime. The rules run on the server only.
    let bonusPaise = 0;
    if (payment.offer_id && payment.bonus_paise > 0) {
      const offer = (await loadOffers(client, ['recharge_bonus'])).find((o) => o.id === payment.offer_id);
      const ctx = await loadCustomerOfferCtx(client, payment.customer_id);
      if (offer && canUseOffer(offer, ctx, now).ok && payment.amount_paise >= Number(offer.min_recharge_paise)) {
        await redeemOffer(client, offer, payment.customer_id, { paymentId: payment.id, discountPaise: payment.bonus_paise }, now);
        await postLedger(client, {
          customerId: payment.customer_id,
          type: 'offer_bonus',
          amountPaise: payment.bonus_paise,
          idempotencyKey: `bonus:${razorpayPaymentId}`,
          description: `${offer.name}: bonus on recharge`,
          paymentId: payment.id,
          offerId: offer.id,
        });
        bonusPaise = payment.bonus_paise;
      }
    }

    const updated = (await client.query(
      `UPDATE payments
          SET status = 'paid', razorpay_payment_id = $2, method = $3, verified_via = $4, paid_at = $5,
              raw_event = $6, bonus_paise = $7
        WHERE id = $1 RETURNING *`,
      [payment.id, razorpayPaymentId, method, via, now, rawEvent, bonusPaise],
    )).rows[0];

    await notify(client, payment.customer_id, {
      type: 'recharge',
      title: 'Wallet recharged',
      body: bonusPaise > 0
        ? `${rupees(payment.amount_paise)} added, plus a ${rupees(bonusPaise)} bonus.`
        : `${rupees(payment.amount_paise)} added to your wallet.`,
      data: { paymentId: payment.id },
    });

    return { payment: updated, alreadyCredited: false, bonusPaise };
  });
}
