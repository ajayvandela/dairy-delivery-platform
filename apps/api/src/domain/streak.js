// Delivery streak: consecutive successful deliveries with no failed payment.
//
// Rules (explained in the README):
//   delivered                                   -> +1
//   skipped / vacation / no delivery that day   -> freeze (no change)
//   failed payment (insufficient_balance)       -> break (back to 0)
//   customer-side failure (unavailable, gate)   -> break
//   our failure (missed window, address issue)  -> freeze: not the customer's fault
//   pending                                     -> ignored (not final yet)

const BREAKING_REASONS = new Set(['insufficient_balance', 'customer_unavailable', 'gate_locked']);

export function computeStreak(history) {
  const sorted = [...history].sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date)));
  let current = 0;
  let longest = 0;
  let lastDate = null;

  for (const day of sorted) {
    if (day.status === 'delivered') {
      current += 1;
      longest = Math.max(longest, current);
      lastDate = String(day.delivery_date).slice(0, 10);
    } else if (BREAKING_REASONS.has(day.failure_reason)) {
      current = 0;
    }
    // everything else freezes the streak
  }

  return { current, longest, lastDate };
}

// Milestones the streak has reached that the customer has not already earned.
export function milestonesReached(currentStreak, milestones, earnedMilestoneIds) {
  const earned = new Set(earnedMilestoneIds);
  return milestones.filter((m) => m.is_active && m.streak_days <= currentStreak && !earned.has(m.id));
}
