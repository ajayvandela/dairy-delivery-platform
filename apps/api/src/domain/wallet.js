// Wallet rules for a single ledger entry. Amounts are signed integer paise:
// credits are positive, debits are negative. The database enforces the same rules.

const CREDIT_TYPES = new Set(['recharge', 'offer_bonus', 'milestone_reward', 'refund', 'admin_credit']);
const DEBIT_TYPES = new Set(['delivery_charge', 'admin_debit']);
const NEEDS_REASON = new Set(['admin_credit', 'admin_debit']);

// Returns the new balance after the entry, or throws if the entry breaks a rule.
export function applyEntry(balancePaise, { type, amountPaise, reason }) {
  if (!Number.isInteger(amountPaise) || amountPaise === 0) {
    throw new Error(`Wallet amount must be a non-zero whole number of paise, got ${amountPaise}`);
  }
  if (CREDIT_TYPES.has(type) && amountPaise < 0) throw new Error(`${type} must be a positive amount`);
  if (DEBIT_TYPES.has(type) && amountPaise > 0) throw new Error(`${type} must be a negative amount`);
  if (!CREDIT_TYPES.has(type) && !DEBIT_TYPES.has(type) && type !== 'reversal') {
    throw new Error(`Unknown wallet entry type: ${type}`);
  }
  if (NEEDS_REASON.has(type) && !(reason && reason.trim())) {
    throw new Error('A reason is required for manual wallet adjustments');
  }
  return balancePaise + amountPaise;
}

// How many of the upcoming delivery days (costs in order) the balance fully pays for.
export function daysCovered(balancePaise, upcomingDayCostsPaise) {
  let remaining = balancePaise;
  let days = 0;
  for (const cost of upcomingDayCostsPaise) {
    if (remaining < cost) break;
    remaining -= cost;
    days += 1;
  }
  return days;
}
