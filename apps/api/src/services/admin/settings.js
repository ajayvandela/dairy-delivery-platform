// Changing the order cutoff and the rider lockout.
//
// After saving, the clock rules run at once (syncWithClock), so the change takes effect now:
// an earlier cutoff locks tomorrow straight away if it has passed; a later lockout reopens
// today's auto-missed stops. A day already locked stays locked: moving the cutoff later then
// applies from the next day, and the response says so.
import { query } from '../../db.js';
import { addDays, formatDate, formatTime, istDate, isPastLockout } from '../../domain/time.js';
import { badRequest } from '../../errors.js';
import { getSettings } from '../settings.js';
import { isLockedInDb, syncWithClock } from '../orders.js';

const FIELDS = ['order_cutoff_time', 'rider_lockout_time', 'late_sync_grace_minutes', 'low_balance_warning_days'];
const minutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

export async function updateSettings(input, now = new Date()) {
  const current = await getSettings();
  const next = { ...current, ...Object.fromEntries(FIELDS.filter((f) => input[f] !== undefined).map((f) => [f, input[f]])) };
  if (minutes(next.rider_lockout_time) <= minutes(current.delivery_window_start)) {
    throw badRequest(`The lockout must be after deliveries start (${formatTime(current.delivery_window_start)})`);
  }

  const cols = FIELDS.filter((f) => input[f] !== undefined);
  if (cols.length) {
    await query(
      `UPDATE app_settings SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = 1`,
      cols.map((c) => input[c]),
    );
  }
  const sync = await syncWithClock(now);
  const settings = await getSettings();

  const tomorrow = addDays(istDate(now), 1);
  const notes = [];
  if (await isLockedInDb({ query }, tomorrow)) {
    notes.push(`Tomorrow's orders (${formatDate(tomorrow)}) are already locked, so the cutoff applies from ${formatDate(addDays(tomorrow, 1))}'s orders.`);
  }
  if (sync.reopen?.reopened) notes.push(`${sync.reopen.reopened} of today's missed stops are open again until ${formatTime(settings.rider_lockout_time)}.`);
  if (sync.lockout?.finalized) notes.push(`${sync.lockout.finalized} of today's open stops were closed as missed.`);
  if (!isPastLockout(istDate(now), now, settings)) notes.push(`Riders can mark today's stops until ${formatTime(settings.rider_lockout_time)}.`);

  return { settings, notes };
}
