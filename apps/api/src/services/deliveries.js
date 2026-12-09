// Rider actions: Delivered / Not delivered. Each action carries a client_action_id that the
// phone generates when the rider taps. An offline action may be synced many times; it is
// applied at most once.
//
// Per action, in one transaction:
//   1. Lock the delivery row, so two actions on the same stop run one after the other.
//   2. Record the client_action_id. If it is already there, return the stored result (duplicate sync).
//   3. Check the rider owns the stop, and check timing against the 7 AM lockout using the
//      server clock (see domain/lockout.js).
//   4. Apply: on Delivered, charge the wallet with the key "charge:<deliveryId>" (so it is never
//      charged twice), update bottles, streak and notifications. On Not delivered, require a
//      reason and do not charge.
import { withTx } from '../db.js';
import { resolveActionTime, checkActionTiming } from '../domain/lockout.js';
import { atIst, formatDate, lockoutInstantFor } from '../domain/time.js';
import { getSettings } from './settings.js';
import { postLedger, rupees } from './wallet.js';
import { refreshStreak } from './streaks.js';
import { notify } from './notifications.js';
import { DateTime } from 'luxon';

export const RIDER_FAILURE_REASONS = ['customer_unavailable', 'gate_locked', 'address_not_found'];
const ACTION_TYPES = ['mark_delivered', 'mark_not_delivered'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REASON_TEXT = {
  customer_unavailable: 'you were unavailable',
  gate_locked: 'the gate was locked',
  address_not_found: 'our rider could not find your address',
};

export async function applyRiderAction(riderId, action, now = new Date()) {
  const { client_action_id: actionId, delivery_id: deliveryId, type } = action;
  const payload = action.payload || {};
  const reject = (reason, extra = {}) => ({ client_action_id: actionId, result: 'rejected', reason, ...extra });

  // Checked here, so one malformed action in a batch is rejected alone instead of failing the batch.
  if (!UUID.test(String(actionId)) || !UUID.test(String(deliveryId))) return reject('invalid_action');
  if (!ACTION_TYPES.includes(type)) return reject('invalid_action');

  const settings = await getSettings();

  return withTx(async (client) => {
    // 1. Lock the stop first. Every action on this stop (including duplicates) now waits its turn.
    // (Locking it later would deadlock: the insert below takes a lighter lock on the same row.)
    const locked = await client.query('SELECT * FROM deliveries WHERE id = $1 FOR UPDATE', [deliveryId]);
    if (locked.rowCount === 0) return reject('delivery_not_found');
    const delivery = locked.rows[0];

    // 2. Duplicate guard: the same client_action_id is only ever applied once.
    const claimed = await client.query(
      `INSERT INTO rider_sync_actions
         (client_action_id, rider_id, delivery_id, action_type, payload, client_recorded_at,
          client_elapsed_ms, server_received_at, result)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'rejected')
       ON CONFLICT (client_action_id) DO NOTHING
       RETURNING client_action_id`,
      [actionId, riderId, deliveryId, type, payload, action.client_recorded_at || null,
        Number.isFinite(action.client_elapsed_ms) ? Math.round(action.client_elapsed_ms) : null, now],
    );
    if (claimed.rowCount === 0) {
      const prev = (await client.query('SELECT * FROM rider_sync_actions WHERE client_action_id = $1', [actionId])).rows[0];
      const current = (await client.query('SELECT status, failure_reason FROM deliveries WHERE id = $1', [deliveryId])).rows[0];
      return {
        client_action_id: actionId, result: prev.result, reason: prev.rejection_reason ?? undefined,
        duplicate: true, delivery: current,
      };
    }

    const finish = async (result, reason, actionAt) => {
      await client.query(
        `UPDATE rider_sync_actions SET result = $2, rejection_reason = $3, computed_action_at = $4
          WHERE client_action_id = $1`,
        [actionId, result, reason ?? null, actionAt ?? null],
      );
      const current = (await client.query('SELECT status, failure_reason FROM deliveries WHERE id = $1', [deliveryId])).rows[0];
      return { client_action_id: actionId, result, reason: reason ?? undefined, delivery: current };
    };

    // 3. Only the assigned rider can act on a stop, and only in time.
    if (delivery.rider_id !== riderId) return finish('rejected', 'not_your_stop');

    const { actionAt } = resolveActionTime({
      serverReceivedAt: now,
      clientElapsedMs: action.client_elapsed_ms,
      clientRecordedAt: action.client_recorded_at,
      clientSentAt: action.client_sent_at,
    });
    const timing = checkActionTiming({
      receivedAt: now,
      actionAt,
      lockoutAt: lockoutInstantFor(delivery.delivery_date, settings),
      dayStart: atIst(delivery.delivery_date, '00:00'),
      graceMinutes: settings.late_sync_grace_minutes,
    });
    if (!timing.ok) return finish('rejected', timing.reason, actionAt);

    // Open stops can be changed. A stop auto-closed at the lockout can still be corrected
    // by an offline action that really happened before the lockout (late sync).
    const isOpen = delivery.status === 'pending';
    const isAutoMissed = delivery.status === 'not_delivered' && delivery.failure_reason === 'missed_delivery_window';
    if (!(isOpen || (isAutoMissed && timing.lateSync))) return finish('rejected', 'already_final', actionAt);

    // 4. Apply.
    if (type === 'mark_delivered') {
      await markDelivered(client, delivery, payload, actionAt, action.client_recorded_at, now);
    } else {
      const reason = payload.reason;
      if (!RIDER_FAILURE_REASONS.includes(reason)) return finish('rejected', 'reason_required', actionAt);
      await client.query(
        `UPDATE deliveries SET status = 'not_delivered', failure_reason = $2, client_action_at = $3, synced_at = $4,
                proof_lat = $5, proof_lng = $6
          WHERE id = $1`,
        [delivery.id, reason, action.client_recorded_at || null, now, payload.lat ?? null, payload.lng ?? null],
      );
      await refreshStreak(client, delivery.customer_id);
      await notify(client, delivery.customer_id, {
        type: 'not_delivered',
        title: 'Delivery not completed today',
        body: `We could not deliver because ${REASON_TEXT[reason]}. You have not been charged.`,
        data: { deliveryId: delivery.id, reason },
      });
    }

    return finish('applied', null, actionAt);
  });
}

async function markDelivered(client, delivery, payload, actionAt, clientRecordedAt, now) {
  const bottlesCollected = Math.max(0, Number.parseInt(payload.bottles_collected ?? 0, 10) || 0);
  const cashCollected = Math.max(0, Number.parseInt(payload.cash_collected_paise ?? 0, 10) || 0);

  await client.query(
    `UPDATE deliveries
        SET status = 'delivered', failure_reason = NULL, delivered_at = $2, client_action_at = $3, synced_at = $4,
            proof_lat = $5, proof_lng = $6, proof_accuracy_m = $7, proof_photo_path = $8,
            bottles_collected = $9, cash_collected_paise = $10
      WHERE id = $1`,
    [delivery.id, actionAt, clientRecordedAt || null, now, payload.lat ?? null, payload.lng ?? null,
      payload.accuracy ?? null, payload.photo_path ?? null, bottlesCollected, cashCollected],
  );

  const items = (await client.query(
    `SELECT i.*, p.name, p.is_returnable_bottle
       FROM delivery_items i JOIN products p ON p.id = i.product_id
      WHERE i.delivery_id = $1`,
    [delivery.id],
  )).rows;

  if (delivery.payable_paise > 0) {
    const offerLine = items.find((i) => i.offer_id);
    const saved = delivery.discount_paise > 0 ? ` (offer saved you ${rupees(delivery.discount_paise)})` : '';
    await postLedger(client, {
      customerId: delivery.customer_id,
      type: 'delivery_charge',
      amountPaise: -delivery.payable_paise,
      idempotencyKey: `charge:${delivery.id}`,
      description: `Delivery on ${formatDate(delivery.delivery_date)}${saved}`,
      deliveryId: delivery.id,
      offerId: offerLine?.offer_id ?? null,
    });
  }

  // Glass bottles: delivered ones become due for return; collected ones are subtracted.
  const bottlesDelivered = items.filter((i) => i.is_returnable_bottle).reduce((n, i) => n + i.quantity, 0);
  await client.query(
    `UPDATE customers
        SET empty_bottles_due = GREATEST(0, empty_bottles_due + $2 - $3),
            first_paid_delivery_at = COALESCE(first_paid_delivery_at, $4)
      WHERE user_id = $1`,
    [delivery.customer_id, bottlesDelivered, bottlesCollected, actionAt],
  );

  await refreshStreak(client, delivery.customer_id);

  const time = DateTime.fromJSDate(actionAt).setZone('Asia/Kolkata').toFormat('h:mm a');
  await notify(client, delivery.customer_id, {
    type: 'delivered',
    title: 'Your order is delivered 🥛',
    body: `Delivered at ${time}: ${items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}.`,
    data: { deliveryId: delivery.id },
  });
}

// Applies a batch of offline actions in the order the rider took them.
export async function applyRiderActions(riderId, actions, now = new Date()) {
  const results = [];
  for (const action of actions) results.push(await applyRiderAction(riderId, action, now));
  return results;
}
