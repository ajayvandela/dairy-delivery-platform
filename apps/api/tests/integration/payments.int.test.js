// Razorpay recharges: credit only after verification, never twice, bonus within its usage limit.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { hasDb, resetDb, closeDb, createCustomer, walletEntries, balance } from './helpers.js';
import { query } from '../../src/db.js';
import {
  createRechargeOrder, creditPayment, quoteRecharge, isValidCheckoutSignature, isValidWebhookSignature,
} from '../../src/services/payments.js';

const now = new Date('2026-12-08T06:00:00Z');
let orderSeq = 0;
const fakeRazorpay = async (amount) => ({ id: `order_test_${++orderSeq}`, amount });

describe('signature checks', () => {
  it('accepts a correct checkout signature and rejects a forged one', () => {
    const secret = 'shh';
    const signature = crypto.createHmac('sha256', secret).update('order_1|pay_1').digest('hex');
    expect(isValidCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature }, secret)).toBe(true);
    expect(isValidCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_2', signature }, secret)).toBe(false);
    expect(isValidCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'abc' }, secret)).toBe(false);
  });

  it('checks webhook signatures against the raw body', () => {
    const body = '{"event":"payment.captured"}';
    const signature = crypto.createHmac('sha256', 'wh').update(body).digest('hex');
    expect(isValidWebhookSignature(body, signature, 'wh')).toBe(true);
    expect(isValidWebhookSignature(`${body} `, signature, 'wh')).toBe(false);
  });
});

describe.skipIf(!hasDb)('wallet recharge', () => {
  let customer;

  beforeEach(async () => {
    await resetDb();
    customer = await createCustomer({ balancePaise: 0 });
    await query(
      `INSERT INTO offers (name, type, min_recharge_paise, bonus_paise, per_customer_limit, starts_at)
       VALUES ('₹100 bonus on ₹2,000', 'recharge_bonus', 200000, 10000, 1, '2026-12-01')`,
    );
  });
  afterAll(async () => { if (hasDb) await closeDb(); });

  it('shows the bonus before payment', async () => {
    expect((await quoteRecharge({ query }, customer.id, 199900, now)).bonusPaise).toBe(0);
    expect(await quoteRecharge({ query }, customer.id, 200000, now)).toMatchObject({ bonusPaise: 10000, totalCreditPaise: 210000 });
  });

  it('credits the recharge and bonus once, even if the checkout callback and webhook both arrive', async () => {
    const { payment } = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    expect(await balance(customer.id)).toBe(0); // nothing credited before verification

    const first = await creditPayment({ razorpayOrderId: payment.razorpay_order_id, razorpayPaymentId: 'pay_A', via: 'checkout_signature' }, now);
    const second = await creditPayment({ razorpayOrderId: payment.razorpay_order_id, razorpayPaymentId: 'pay_A', amountPaise: 200000, via: 'webhook' }, now);

    expect(first).toMatchObject({ alreadyCredited: false, bonusPaise: 10000 });
    expect(second.alreadyCredited).toBe(true);
    expect(await balance(customer.id)).toBe(210000);
    expect((await walletEntries(customer.id)).map((e) => e.type)).toEqual(['recharge', 'offer_bonus']);
  });

  it('five simultaneous callbacks credit once', async () => {
    const { payment } = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    await Promise.all(Array.from({ length: 5 }, () =>
      creditPayment({ razorpayOrderId: payment.razorpay_order_id, razorpayPaymentId: 'pay_B', via: 'webhook' }, now)));
    expect(await balance(customer.id)).toBe(210000);
  });

  it('the bonus respects the per-customer usage limit', async () => {
    const one = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    await creditPayment({ razorpayOrderId: one.payment.razorpay_order_id, razorpayPaymentId: 'pay_1', via: 'checkout_signature' }, now);

    const two = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    expect(two.quote.bonusPaise).toBe(0);
    const r = await creditPayment({ razorpayOrderId: two.payment.razorpay_order_id, razorpayPaymentId: 'pay_2', via: 'checkout_signature' }, now);
    expect(r.bonusPaise).toBe(0);
    expect(await balance(customer.id)).toBe(410000); // 2 × ₹2,000 + one ₹100 bonus
  });

  it('a bonus promised at order time is not paid if the limit was used up before payment', async () => {
    // Two orders both quoted the bonus; only the first one paid gets it.
    const a = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    const b = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    expect(a.quote.bonusPaise).toBe(10000);
    expect(b.quote.bonusPaise).toBe(10000);

    await creditPayment({ razorpayOrderId: a.payment.razorpay_order_id, razorpayPaymentId: 'pay_a', via: 'webhook' }, now);
    const rb = await creditPayment({ razorpayOrderId: b.payment.razorpay_order_id, razorpayPaymentId: 'pay_b', via: 'webhook' }, now);
    expect(rb.bonusPaise).toBe(0);
    expect((await walletEntries(customer.id)).filter((e) => e.type === 'offer_bonus')).toHaveLength(1);
  });

  it('rejects a webhook whose amount does not match the order', async () => {
    const { payment } = await createRechargeOrder({ query }, customer.id, 200000, now, fakeRazorpay);
    await expect(creditPayment({ razorpayOrderId: payment.razorpay_order_id, razorpayPaymentId: 'pay_x', amountPaise: 100, via: 'webhook' }, now))
      .rejects.toThrow(/does not match/);
    expect(await balance(customer.id)).toBe(0);
  });

  it('rejects recharge amounts outside the allowed range', async () => {
    await expect(createRechargeOrder({ query }, customer.id, 5000, now, fakeRazorpay)).rejects.toThrow(/between/);
  });
});
