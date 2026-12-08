// Display helpers. Business dates are IST calendar dates ('YYYY-MM-DD') sent by the server;
// the app never decides dates or cutoffs from the phone's clock.

export function rupees(paise, { sign = false } = {}) {
  const value = Math.abs(paise) / 100;
  const text = `₹${value.toLocaleString('en-IN', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  if (!sign) return paise < 0 ? `-${text}` : text;
  return paise < 0 ? `− ${text}` : `+ ${text}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// '2026-12-09' -> Date at noon UTC, so the weekday is right in any phone time zone.
export function parseDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function dayLabel(date) {
  const d = parseDate(date);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`;
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function addDaysTo(date, days) {
  const d = parseDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Time and date of an instant, shown in IST.
export function istTime(iso) {
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}

export function istDateTime(iso) {
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

// "1h 24m" / "12m" / "45s" until an instant (for the cutoff countdown).
export function countdown(ms) {
  if (ms <= 0) return null;
  const minutes = Math.floor(ms / 60000);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  if (minutes >= 1) return `${minutes}m`;
  return `${Math.ceil(ms / 1000)}s`;
}

export const INSTRUCTIONS = [
  { value: 'ring_bell', label: 'Ring the bell' },
  { value: 'leave_at_door', label: 'Leave at the door' },
  { value: 'hang_on_gate', label: 'Hang the bag on the gate' },
  { value: 'call_on_arrival', label: 'Call when you arrive' },
  { value: 'other', label: 'Something else (add a note)' },
];

export const instructionLabel = (v) => INSTRUCTIONS.find((i) => i.value === v)?.label ?? v;

export const WEEKDAYS = [
  { value: 1, short: 'M', label: 'Mon' }, { value: 2, short: 'T', label: 'Tue' }, { value: 3, short: 'W', label: 'Wed' },
  { value: 4, short: 'T', label: 'Thu' }, { value: 5, short: 'F', label: 'Fri' }, { value: 6, short: 'S', label: 'Sat' },
  { value: 7, short: 'S', label: 'Sun' },
];
