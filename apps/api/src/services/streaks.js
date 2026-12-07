// Recomputes a customer's streak from their delivery history and awards milestones.
import { computeStreak, milestonesReached } from '../domain/streak.js';
import { postLedger, rupees } from './wallet.js';
import { notify } from './notifications.js';

// Must run inside a transaction.
export async function refreshStreak(client, customerId) {
  const history = await client.query(
    'SELECT delivery_date, status, failure_reason FROM deliveries WHERE customer_id = $1',
    [customerId],
  );
  const streak = computeStreak(history.rows);

  await client.query(
    `UPDATE customers SET current_streak = $2, longest_streak = $3, streak_last_date = $4 WHERE user_id = $1`,
    [customerId, streak.current, streak.longest, streak.lastDate],
  );

  const milestones = (await client.query('SELECT * FROM milestones')).rows;
  const earned = (await client.query('SELECT milestone_id FROM customer_milestones WHERE customer_id = $1', [customerId]))
    .rows.map((r) => r.milestone_id);

  const awarded = [];
  for (const milestone of milestonesReached(streak.current, milestones, earned)) {
    // ON CONFLICT DO NOTHING + UNIQUE(customer_id, milestone_id): a milestone is never earned twice.
    const inserted = await client.query(
      `INSERT INTO customer_milestones (customer_id, milestone_id, streak_value)
       VALUES ($1, $2, $3) ON CONFLICT (customer_id, milestone_id) DO NOTHING RETURNING id`,
      [customerId, milestone.id, streak.current],
    );
    if (inserted.rowCount === 0) continue;

    if (milestone.reward_type === 'wallet_credit' && milestone.reward_paise > 0) {
      await postLedger(client, {
        customerId,
        type: 'milestone_reward',
        amountPaise: milestone.reward_paise,
        idempotencyKey: `reward:${customerId}:${milestone.id}`,
        description: `${milestone.name} reward`,
        milestoneId: milestone.id,
      });
    }
    await notify(client, customerId, {
      type: 'milestone',
      title: `${milestone.badge_icon || '🏅'} ${milestone.name}!`,
      body: milestone.reward_paise > 0
        ? `${streak.current} deliveries in a row. ${rupees(milestone.reward_paise)} added to your wallet.`
        : `${streak.current} deliveries in a row. Keep it going!`,
      data: { milestoneId: milestone.id },
    });
    awarded.push(milestone);
  }

  return { ...streak, awarded };
}
