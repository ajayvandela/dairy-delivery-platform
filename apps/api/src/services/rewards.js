// The consumer's Rewards screen: streak, every milestone (earned or not), and a
// day-by-day history that explains what each recent day did to the streak.
// Everything here is read-only; streaks and rewards are written by streaks.js.
import { query } from '../db.js';
import { addDays, formatDate, istDate } from '../domain/time.js';
import { streakEffect } from '../domain/streak.js';

const HISTORY_DAYS = 14;

// Plain-language reason shown next to each day in the history.
function explainDay(day, onVacation) {
  if (day.status === 'delivered') return 'Delivered';
  if (day.status === 'pending') return 'On its way';
  if (day.status === 'skipped') {
    if (day.failure_reason === 'insufficient_balance') return 'Not enough balance';
    return onVacation ? 'On vacation' : 'Skipped';
  }
  // not_delivered
  return {
    customer_unavailable: 'No one available',
    gate_locked: 'Gate locked',
    address_not_found: 'Rider could not find the address',
    missed_delivery_window: 'Rider missed the delivery window',
  }[day.failure_reason] || 'Not delivered';
}

export async function getRewards(customerId, now = new Date()) {
  const today = istDate(now);
  const from = addDays(today, -(HISTORY_DAYS - 1));

  const customer = (await query(
    'SELECT current_streak, longest_streak FROM customers WHERE user_id = $1',
    [customerId],
  )).rows[0];
  const current = customer?.current_streak ?? 0;

  const milestones = (await query(
    `SELECT m.id, m.name, m.badge_icon, m.streak_days, m.reward_type, m.reward_paise,
            cm.achieved_at
       FROM milestones m
       LEFT JOIN customer_milestones cm ON cm.milestone_id = m.id AND cm.customer_id = $1
      WHERE m.is_active OR cm.id IS NOT NULL
      ORDER BY m.streak_days`,
    [customerId],
  )).rows.map((m) => ({
    id: m.id,
    name: m.name,
    badge_icon: m.badge_icon,
    streak_days: m.streak_days,
    reward_paise: Number(m.reward_paise),
    earned: Boolean(m.achieved_at),
    earned_at: m.achieved_at,
    // Days still needed; 0 once earned.
    remaining: m.achieved_at ? 0 : Math.max(0, m.streak_days - current),
  }));

  const days = (await query(
    `SELECT delivery_date::text AS delivery_date, status, failure_reason
       FROM deliveries
      WHERE customer_id = $1 AND delivery_date BETWEEN $2 AND $3
      ORDER BY delivery_date DESC`,
    [customerId, from, today],
  )).rows;
  const vacations = (await query(
    `SELECT start_date::text AS start_date, end_date::text AS end_date FROM vacation_pauses
      WHERE customer_id = $1 AND cancelled_at IS NULL AND start_date <= $3 AND end_date >= $2`,
    [customerId, from, today],
  )).rows;
  const onVacation = (date) => vacations.some((v) => v.start_date <= date && date <= v.end_date);

  const rewardsPaise = (await query(
    `SELECT coalesce(sum(amount_paise), 0)::bigint AS n
       FROM wallet_transactions WHERE customer_id = $1 AND type = 'milestone_reward'`,
    [customerId],
  )).rows[0].n;

  return {
    streak: { current, longest: customer?.longest_streak ?? 0 },
    milestones,
    rewards_earned_paise: Number(rewardsPaise),
    history: days.map((d) => ({
      date: d.delivery_date,
      label: formatDate(d.delivery_date),
      effect: streakEffect(d), // counts | pauses | resets | pending
      reason: explainDay(d, onVacation(d.delivery_date)),
    })),
  };
}
