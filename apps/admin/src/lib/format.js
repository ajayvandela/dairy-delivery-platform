// Display helpers. Dates from the server are IST business dates ('2026-12-10').
export function rupees(paise, { sign = false } = {}) {
  const v = Math.abs(Number(paise)) / 100;
  const text = `₹${v.toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  if (Number(paise) < 0) return `−${text}`;
  return sign ? `+${text}` : text;
}

export const toPaise = (rupeesValue) => Math.round(Number(rupeesValue) * 100);

const parse = (d) => new Date(`${d}T12:00:00Z`);
export function dayLabel(date) {
  return parse(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function istTime(iso) {
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}

export function istDateTime(iso) {
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// "20:00:00" -> "8:00 PM"
export function clockLabel(time) {
  const [h, m] = String(time).split(':').map(Number);
  return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString('en-IN', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
}

export const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);

export function countdown(ms) {
  if (ms <= 0) return null;
  const m = Math.floor(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

export const CATEGORY = { milk: 'Milk', curd: 'Curd', paneer: 'Paneer', ghee: 'Ghee', butter: 'Butter', other: 'Other' };
