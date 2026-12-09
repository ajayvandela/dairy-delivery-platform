// Rider endpoints.
//
//   GET  /rider/route?day=today|tomorrow   the route, its load summary and the lockout time
//   POST /rider/sync                       a batch of offline actions; one result per action
//
// The phone queues Delivered / Not delivered taps while offline and sends them here later.
// Each action has a client_action_id made on the phone, so a batch can be re-sent safely:
// an action already applied returns its stored result and changes nothing.
import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../validate.js';
import { requireRole } from '../middleware/auth.js';
import { maybeSyncWithClock } from '../services/orders.js';
import { applyRiderActions } from '../services/deliveries.js';
import { getRiderRoute } from '../services/rider.js';

export const router = Router();
router.use(requireRole('rider'));

router.get('/route', async (req, res) => {
  const { day } = parse(z.object({ day: z.enum(['today', 'tomorrow']).default('today') }), req.query);
  await maybeSyncWithClock(req.now); // lock / close days that are due, before reading
  res.json(await getRiderRoute(req.user.id, day, req.now));
});

// Individual actions are checked one by one in applyRiderAction (a bad one is rejected
// on its own), so this only checks the batch's shape.
const syncBody = z.object({
  client_sent_at: z.string().datetime({ offset: true }).optional(),
  actions: z.array(z.object({}).passthrough()).max(200, 'Send at most 200 actions at a time'),
});

router.post('/sync', async (req, res) => {
  const body = parse(syncBody, req.body);
  await maybeSyncWithClock(req.now);
  // The send time lets the server correct a phone clock that is wrong (see domain/lockout.js).
  const actions = body.actions.map((a) => ({ ...a, client_sent_at: body.client_sent_at }));
  const results = await applyRiderActions(req.user.id, actions, req.now);
  res.json({ server_now: req.now.toISOString(), results });
});
