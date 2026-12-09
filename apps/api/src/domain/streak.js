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

// What one delivery day does to the streak: 'counts' (+1), 'resets' (back to 0),
// 'pauses' (no change) or 'pending' (not final yet, ignored).
// computeStreak and the app's streak history both use this, so they always agree.
export function streakEffect(day) {
  if (day.status === 'delivered') return 'counts';
  if (day.status === 'pending') return 'pending';
  if (BREAKING_REASONS.has(day.failure_reason)) return 'resets';
  return 'pauses';
}

export function computeStreak(history) {
  const sorted = [...history].sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date)));
  let current = 0;
  let longest = 0;
  let lastDate = null;

  for (const day of sorted) {
    const effect = streakEffect(day);
    if (effect === 'counts') {
      current += 1;
      longest = Math.max(longest, current);
      lastDate = String(day.delivery_date).slice(0, 10);
    } else if (effect === 'resets') {
      current = 0;
    }
    // 'pauses' and 'pending' leave the streak as it is
  }

  return { current, longest, lastDate };
}

// Milestones the streak has reached that the customer has not already earned.
export function milestonesReached(currentStreak, milestones, earnedMilestoneIds) {
  const earned = new Set(earnedMilestoneIds);
  return milestones.filter((m) => m.is_active && m.streak_days <= currentStreak && !earned.has(m.id));
}
