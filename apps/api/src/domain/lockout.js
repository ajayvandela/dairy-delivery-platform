// Deciding whether a rider's action happened in time, without trusting the phone's clock.
//
// The phone sends, for each action:
//   clientElapsedMs  - milliseconds between the tap and the sync, measured with a monotonic
//                      clock (performance.now()). Changing the phone's clock does not affect it.
//   clientRecordedAt - the phone's wall-clock time at the tap (can be wrong or tampered with).
//   clockOffsetMs    - (server time - phone time) measured at the last successful route fetch.
//
// The server always trusts its own receive time first.

export function resolveActionTime({ serverReceivedAt, clientElapsedMs, clientRecordedAt, clockOffsetMs = 0 }) {
  let actionAt;
  let source;

  if (Number.isFinite(clientElapsedMs) && clientElapsedMs >= 0) {
    actionAt = new Date(serverReceivedAt.getTime() - clientElapsedMs);
    source = 'monotonic';
  } else if (clientRecordedAt) {
    actionAt = new Date(new Date(clientRecordedAt).getTime() + (Number(clockOffsetMs) || 0));
    source = 'device_clock';
  } else {
    actionAt = serverReceivedAt;
    source = 'server';
  }

  // An action cannot have happened after the server received it.
  if (actionAt.getTime() > serverReceivedAt.getTime()) actionAt = serverReceivedAt;

  return { actionAt, source };
}

// Can a Delivered / Not delivered action be accepted?
//  - received before the lockout: always yes (the server clock decides)
//  - received after the lockout: only if the action itself happened before the lockout
//    AND the sync arrived within the grace window after the lockout
export function checkActionTiming({ receivedAt, actionAt, lockoutAt, dayStart, graceMinutes }) {
  if (receivedAt.getTime() < lockoutAt.getTime()) return { ok: true, lateSync: false };

  if (actionAt.getTime() < dayStart.getTime()) return { ok: false, reason: 'implausible_time' };
  if (actionAt.getTime() >= lockoutAt.getTime()) return { ok: false, reason: 'missed_delivery_window' };

  const graceEnds = lockoutAt.getTime() + graceMinutes * 60 * 1000;
  if (receivedAt.getTime() > graceEnds) return { ok: false, reason: 'sync_too_late' };

  return { ok: true, lateSync: true };
}
