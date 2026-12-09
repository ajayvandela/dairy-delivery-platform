// The rider's route, with an offline fallback and a clock the phone can't fake.
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cacheGet, cacheSet, latestActionFor } from './store';

// Server time = the server's clock at the last route download + monotonic time since then.
// Changing the phone's clock doesn't move it. Used for the lockout countdown and to hide the
// Delivered button after the lockout (the server checks again anyway).
let anchor = null; // { serverMs, monoMs }
export function serverNow() {
  if (!anchor) return Date.now(); // never reached the server since the app started
  return anchor.serverMs + (performance.now() - anchor.monoMs);
}

// Downloads the route and saves a copy. With no connection, shows the saved copy instead,
// marked fromCache so the screen can say how old it is.
export function useRiderRoute(day) {
  const userId = useAuth((s) => s.user?.id);
  const key = `route:${userId}:${day}`;
  return useQuery({
    queryKey: ['rider-route', day],
    queryFn: async () => {
      try {
        const route = await api(`/rider/route?day=${day}`, { timeoutMs: 20000 });
        anchor = { serverMs: Date.parse(route.server_now), monoMs: performance.now() };
        const saved = { ...route, saved_at: route.server_now };
        await cacheSet(key, saved);
        return { ...saved, fromCache: false };
      } catch (e) {
        if (e.status !== 0) throw e; // the server answered with an error: show it
        const saved = await cacheGet(key);
        if (!saved) throw e;
        return { ...saved, fromCache: true };
      }
    },
    retry: false, // offline: fall back to the saved copy at once instead of retrying
    networkMode: 'always', // run queryFn even when offline, so the saved copy is used
    refetchInterval: 60 * 1000,
  });
}

// What to show for a stop: the server's status, or the rider's own tap on this phone if
// the server hasn't heard about it yet.
//   kind: 'open' | 'delivered' | 'not_delivered'
//   pending: true while the tap is waiting to be sent
//   rejected: the server's reason, if the last tap here was refused
export function stopView(stop, actions) {
  const local = stop.id ? latestActionFor(actions, stop.id) : null;
  const server = stop.status === 'pending' ? 'open' : stop.status;

  // A tap not sent yet shows first: e.g. an offline Delivered at 6:50 on a stop the server
  // auto-closed at 7:00 may still be accepted when it syncs (late sync).
  const showLocal = local && (local.state === 'queued' || (local.state === 'applied' && server === 'open'));
  if (!showLocal && server !== 'open') {
    return { kind: server, reason: stop.failure_reason, at: stop.delivered_at, pending: false, local };
  }
  if (showLocal) {
    return {
      kind: local.type === 'mark_delivered' ? 'delivered' : 'not_delivered',
      reason: local.payload.reason ?? null,
      at: local.recorded_at,
      pending: local.state === 'queued',
      local,
    };
  }
  return { kind: 'open', pending: false, rejected: local?.state === 'rejected' ? local.reason : null, local };
}

export const FAILURE_LABEL = {
  customer_unavailable: 'Customer not available',
  gate_locked: 'Gate locked',
  address_not_found: "Couldn't find the address",
  missed_delivery_window: 'Missed: after the lockout',
  insufficient_balance: 'Low balance',
};

export const REJECTION_TEXT = {
  missed_delivery_window: 'Marked after the lockout, so it was not accepted.',
  sync_too_late: 'Reached the server too long after the lockout to be accepted.',
  implausible_time: "The tap time didn't make sense, so it was not accepted.",
  already_final: 'This stop was already closed.',
  not_your_stop: 'This stop is no longer on your route.',
  reason_required: 'Pick a reason for Not delivered.',
  invalid_action: 'This tap could not be read. Mark the stop again.',
  delivery_not_found: 'This stop no longer exists.',
};

// One line describing a stop's state, for the route list.
export function statusText(v) {
  if (v.rejected) return 'Not accepted: tap to see why';
  if (v.kind === 'open') return 'To deliver';
  const what = v.kind === 'delivered' ? 'Delivered' : `Not delivered: ${FAILURE_LABEL[v.reason] || v.reason}`;
  return v.pending ? `${what} (waiting to sync)` : what;
}


// Stops are opened by delivery id; preview stops (tomorrow, before the cutoff) have none yet,
// so they use the customer id, which is unique within one day.
export const stopKey = (stop) => stop.id || `c:${stop.customer.id}`;
