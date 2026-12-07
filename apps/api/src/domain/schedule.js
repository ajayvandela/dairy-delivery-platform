// Which subscriptions deliver on a given date, and in what quantity.
import { DateTime } from 'luxon';
import { IST } from './time.js';

// 1 = Monday ... 7 = Sunday
export function isoWeekday(date) {
  return DateTime.fromISO(date, { zone: IST }).weekday;
}

function daysBetween(from, to) {
  return Math.round(DateTime.fromISO(to, { zone: IST }).diff(DateTime.fromISO(from, { zone: IST }), 'days').days);
}

// pg returns `date` columns as strings (see db.js), but be safe with Date objects too.
function toDateString(value) {
  if (!value) return null;
  if (value instanceof Date) return DateTime.fromJSDate(value).setZone(IST).toISODate();
  return String(value).slice(0, 10);
}

export function deliversOn(subscription, date) {
  const start = toDateString(subscription.start_date);
  const end = toDateString(subscription.end_date);

  if (subscription.status === 'cancelled' && !end) return false;
  if (date < start) return false;
  if (end && date > end) return false;

  switch (subscription.frequency) {
    case 'daily':
      return true;
    case 'alternate_days':
      return daysBetween(start, date) % 2 === 0;
    case 'weekdays':
      return (subscription.weekdays || []).map(Number).includes(isoWeekday(date));
    default:
      return false;
  }
}

// The latest quantity change that has taken effect by `date`, else the base quantity.
export function quantityOn(subscription, changes, date) {
  let latest = null;
  for (const change of changes) {
    if (change.subscription_id !== subscription.id) continue;
    const from = toDateString(change.effective_from);
    if (from <= date && (!latest || from > toDateString(latest.effective_from))) latest = change;
  }
  return latest ? latest.quantity : subscription.quantity;
}

export function isOnVacation(vacations, date) {
  return vacations.some(
    (v) => !v.cancelled_at && toDateString(v.start_date) <= date && date <= toDateString(v.end_date),
  );
}
