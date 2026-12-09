// All business time runs on IST, whatever the server's or the phone's time zone.
// Calendar dates are plain 'YYYY-MM-DD' strings meaning "that day in IST".
// Every function takes `now` as an argument so tests can control the clock.
import { DateTime } from 'luxon';

export const IST = 'Asia/Kolkata';

// "20:00" or "20:00:00" -> { hour: 20, minute: 0 }
function parseTime(time) {
  const [hour, minute] = String(time).split(':').map(Number);
  return { hour, minute };
}

// The IST calendar date of an instant.
export function istDate(now = new Date()) {
  return DateTime.fromJSDate(now).setZone(IST).toISODate();
}

export function addDays(date, days) {
  return DateTime.fromISO(date, { zone: IST }).plus({ days }).toISODate();
}

// The instant of an IST wall-clock time on an IST date, e.g. atIst('2026-12-08', '20:00').
export function atIst(date, time) {
  const { hour, minute } = parseTime(time);
  return DateTime.fromISO(date, { zone: IST }).set({ hour, minute, second: 0, millisecond: 0 }).toJSDate();
}

// Orders for a delivery date lock at the cutoff time on the day before.
export function cutoffInstantFor(deliveryDate, settings) {
  return atIst(addDays(deliveryDate, -1), settings.order_cutoff_time);
}

export function isDateLocked(deliveryDate, now, settings) {
  return now.getTime() >= cutoffInstantFor(deliveryDate, settings).getTime();
}

// The first delivery date a customer can still change:
// tomorrow before the cutoff, the day after tomorrow once it has passed.
// tomorrowLocked: tomorrow's orders are already frozen in the database. That wins over the
// clock, e.g. when the admin moves the cutoff later after tomorrow was already locked.
export function firstEditableDate(now, settings, { tomorrowLocked = false } = {}) {
  const tomorrow = addDays(istDate(now), 1);
  return tomorrowLocked || isDateLocked(tomorrow, now, settings) ? addDays(tomorrow, 1) : tomorrow;
}

// Riders cannot mark deliveries after the lockout time on the delivery date.
export function lockoutInstantFor(deliveryDate, settings) {
  return atIst(deliveryDate, settings.rider_lockout_time);
}

export function isPastLockout(deliveryDate, now, settings) {
  return now.getTime() >= lockoutInstantFor(deliveryDate, settings).getTime();
}

// "Wed, 10 Dec": used in messages shown to customers.
export function formatDate(date) {
  return DateTime.fromISO(date, { zone: IST }).toFormat('ccc, d LLL');
}

// "8:00 PM"
export function formatTime(time) {
  const { hour, minute } = parseTime(time);
  return DateTime.fromObject({ hour, minute }, { zone: IST }).toFormat('h:mm a');
}

// When a change made `now` takes effect, and the sentence the app shows about it.
export function describeChangeTiming(now, settings, { tomorrowLocked = false } = {}) {
  const tomorrow = addDays(istDate(now), 1);
  const effectiveFrom = firstEditableDate(now, settings, { tomorrowLocked });
  const afterCutoff = effectiveFrom !== tomorrow;
  const cutoff = formatTime(settings.order_cutoff_time);
  const message = afterCutoff
    ? `It's past today's ${cutoff} cutoff, so tomorrow's order is already locked. This change applies from ${formatDate(effectiveFrom)}.`
    : `This change applies from tomorrow, ${formatDate(effectiveFrom)}.`;
  return { effectiveFrom, afterCutoff, message };
}
