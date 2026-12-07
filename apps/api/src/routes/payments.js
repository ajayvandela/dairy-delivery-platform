// Wallet recharges through Razorpay (test mode).
//
//   POST /payments/orders       (consumer)  create a Razorpay order on the server -> checkout URL
//   GET  /pay/:paymentId        (public)    hosted checkout page, opened in the app's WebView
//   POST /payments/verify       (public)    checkout callback: verify signature, then credit
//   POST /webhooks/razorpay     (Razorpay)  webhook: verify signature, then credit (backup path)
//   GET  /payments/:paymentId   (consumer)  payment status, for the app to refresh
//
// The key secret never leaves the server: the page only gets the public key id.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { parse } from '../validate.js';
import { AppError, notFound } from '../errors.js';
import { requireRole } from '../middleware/auth.js';
import {
  createRechargeOrder, creditPayment, isValidCheckoutSignature, isValidWebhookSignature,
} from '../services/payments.js';
import { rupees } from '../services/wallet.js';

export const router = Router();

router.post('/payments/orders', requireRole('consumer'), async (req, res) => {
  const { amount_paise: amount } = parse(z.object({ amount_paise: z.number().int() }), req.body);
  const { payment, quote } = await createRechargeOrder({ query }, req.user.id, amount, req.now);
  res.status(201).json({
    payment_id: payment.id,
    checkout_url: `${config.PUBLIC_API_URL}/pay/${payment.id}`,
    quote,
  });
});

router.get('/payments/:paymentId', requireRole('consumer'), async (req, res) => {
  const p = (await query(
    'SELECT id, status, amount_paise, bonus_paise, paid_at FROM payments WHERE id = $1 AND customer_id = $2',
    [parse(z.string().uuid(), req.params.paymentId), req.user.id],
  )).rows[0];
  if (!p) throw notFound('Payment not found');
  res.json(p);
});

router.post('/payments/verify', async (req, res) => {
  const body = parse(z.object({
    razorpay_order_id: z.string().min(1),
    razorpay_payment_id: z.string().min(1),
    razorpay_signature: z.string().min(1),
  }), req.body);
  const valid = isValidCheckoutSignature({
    orderId: body.razorpay_order_id, paymentId: body.razorpay_payment_id, signature: body.razorpay_signature,
  });
  if (!valid) throw new AppError(400, 'invalid_signature', 'Payment could not be verified');

  const result = await creditPayment({
    razorpayOrderId: body.razorpay_order_id, razorpayPaymentId: body.razorpay_payment_id, via: 'checkout_signature',
  }, req.now);
  res.json({
    ok: true,
    already_credited: result.alreadyCredited,
    amount_paise: result.payment.amount_paise,
    bonus_paise: result.bonusPaise,
  });
});

router.post('/webhooks/razorpay', async (req, res) => {
  if (!isValidWebhookSignature(req.rawBody, req.get('x-razorpay-signature'))) {
    throw new AppError(400, 'invalid_signature', 'Bad webhook signature');
  }
  const event = req.body;
  const payment = event?.payload?.payment?.entity;
  if (!['payment.captured', 'order.paid'].includes(event?.event) || !payment?.order_id) {
    return res.json({ ok: true, ignored: event?.event });
  }
  try {
    const result = await creditPayment({
      razorpayOrderId: payment.order_id, razorpayPaymentId: payment.id, amountPaise: payment.amount,
      method: payment.method, via: 'webhook', rawEvent: event,
    }, req.now);
    return res.json({ ok: true, already_credited: result.alreadyCredited });
  } catch (err) {
    // An order we never created (e.g. from another app on the same account): acknowledge it, don't retry.
    if (err.status === 404) return res.json({ ok: true, ignored: 'unknown_order' });
    throw err;
  }
});

// ---------- Hosted checkout page ----------

// JSON that is safe to place inside a <script> tag.
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

router.get('/pay/:paymentId', async (req, res) => {
  const idCheck = z.string().uuid().safeParse(req.params.paymentId);
  const p = idCheck.success ? (await query(
    `SELECT p.*, u.name, u.phone FROM payments p JOIN users u ON u.id = p.customer_id WHERE p.id = $1`,
    [idCheck.data],
  )).rows[0] : null;
  if (!p) return res.status(404).send('Payment not found');

  const options = {
    key: config.RAZORPAY_KEY_ID,
    order_id: p.razorpay_order_id,
    amount: p.amount_paise,
    currency: 'INR',
    name: 'Worli Dairy',
    description: 'Wallet recharge',
    prefill: { name: p.name, contact: p.phone ? `+91${p.phone}` : undefined },
    theme: { color: '#1B2A4A' },
  };
  const page = {
    alreadyPaid: p.status === 'paid',
    amountLabel: rupees(p.amount_paise),
    bonusLabel: p.bonus_paise > 0 ? rupees(p.bonus_paise) : null,
  };

  res.set('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Worli Dairy · Recharge</title>
<style>
  body { margin: 0; font-family: -apple-system, Roboto, sans-serif; background: #F3F6FA; color: #16213A; }
  .card { max-width: 420px; margin: 48px auto; background: #fff; border-radius: 16px; padding: 28px 24px; text-align: center; box-shadow: 0 2px 12px rgba(0,0,0,.06); }
  h1 { font-size: 18px; margin: 0 0 4px; color: #1B2A4A; }
  .amount { font-size: 36px; font-weight: 700; margin: 16px 0 4px; }
  .bonus { color: #2F8F5B; font-weight: 600; margin: 0 0 20px; }
  button { width: 100%; padding: 16px; border: 0; border-radius: 12px; background: #1B2A4A; color: #F3F6FA; font-size: 17px; font-weight: 600; }
  #msg { margin-top: 16px; min-height: 20px; color: #555; }
  .test { margin-top: 18px; font-size: 12px; color: #888; }
</style></head>
<body><div class="card">
  <h1>Worli Dairy wallet</h1>
  <div class="amount" id="amount"></div>
  <p class="bonus" id="bonus"></p>
  <button id="pay">Pay now</button>
  <div id="msg"></div>
  <div class="test">Razorpay test mode: no real money is charged.</div>
</div>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
  var options = ${scriptJson(options)};
  var page = ${scriptJson(page)};
  var msg = document.getElementById('msg');
  var button = document.getElementById('pay');
  document.getElementById('amount').textContent = page.amountLabel;
  document.getElementById('bonus').textContent = page.bonusLabel ? '+ ' + page.bonusLabel + ' bonus credit' : '';

  // Tell the app what happened (when shown inside the app's WebView).
  function send(message) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }

  options.handler = function (response) {
    button.disabled = true;
    msg.textContent = 'Verifying your payment…';
    fetch('/payments/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(response) })
      .then(function (r) { return r.json().then(function (body) { return { ok: r.ok, body: body }; }); })
      .then(function (r) {
        if (r.ok) {
          msg.textContent = 'Payment successful. Wallet updated.';
          send({ type: 'success', amount_paise: r.body.amount_paise, bonus_paise: r.body.bonus_paise });
        } else {
          msg.textContent = (r.body.error && r.body.error.message) || 'Could not verify the payment.';
          send({ type: 'failed', message: msg.textContent });
        }
      })
      .catch(function () {
        msg.textContent = 'Network problem. If money was taken, your wallet will update shortly.';
        send({ type: 'pending' });
      });
  };
  options.modal = { ondismiss: function () { msg.textContent = 'Payment cancelled.'; send({ type: 'dismissed' }); } };

  if (page.alreadyPaid) {
    button.style.display = 'none';
    msg.textContent = 'This recharge is already paid.';
    send({ type: 'success' });
  } else {
    var checkout = new Razorpay(options);
    checkout.on('payment.failed', function (e) {
      msg.textContent = 'Payment failed: ' + (e.error && e.error.description || 'please try again');
      send({ type: 'failed', message: msg.textContent });
    });
    button.onclick = function () { checkout.open(); };
    checkout.open();
  }
</script>
</body></html>`);
});
