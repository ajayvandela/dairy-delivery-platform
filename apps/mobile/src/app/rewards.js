// Streak and rewards: the streak, every milestone on the way, and what each recent
// day did to the streak. The server works all of this out; the app only shows it.
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRewards } from '../lib/queries';
import { istDateTime, rupees } from '../lib/format';
import { ErrorState, Loading, Screen, Section, T } from '../components/ui';
import { colors, fonts, radius, space } from '../theme';

// How each kind of day looks in the history. Matches streakEffect() on the server.
const EFFECT = {
  counts: { label: '+1', fg: colors.leaf, bg: colors.leafSoft },
  pauses: { label: 'Paused', fg: colors.slate, bg: colors.milk },
  resets: { label: 'Reset', fg: colors.chilli, bg: colors.chilliSoft },
  pending: { label: 'Today', fg: '#8A5A12', bg: colors.marigoldSoft },
};

export default function Rewards() {
  const rewards = useRewards();

  if (rewards.isPending) return <Screen edges={['bottom']}><Loading /></Screen>;
  if (rewards.isError) return <Screen edges={['bottom']}><ErrorState error={rewards.error} onRetry={rewards.refetch} /></Screen>;
  const r = rewards.data;

  return (
    <Screen edges={['bottom']} onRefresh={rewards.refetch} refreshing={rewards.isRefetching}>
      <View style={styles.hero}>
        <T style={styles.heroNumber}>{r.streak.current}</T>
        <T variant="subheading" color={colors.onInk}>
          {r.streak.current === 1 ? 'delivery' : 'deliveries'} in a row
        </T>
        <T variant="small" color={colors.onInkMuted} style={{ marginTop: space.sm }}>
          Best so far: {r.streak.longest}. Rewards earned: {rupees(r.rewards_earned_paise)}.
        </T>
      </View>

      <Section title="Milestones">
        {r.milestones.map((m) => (
          <View key={m.id} style={[styles.milestone, m.earned && styles.milestoneEarned]}>
            <T style={[styles.badgeIcon, !m.earned && styles.badgeLocked]}>{m.badge_icon || '🏅'}</T>
            <View style={{ flex: 1 }}>
              <T variant="subheading">{m.name}</T>
              <T variant="small" color={colors.slate}>
                {m.reward_paise ? `${rupees(m.reward_paise)} wallet credit` : 'Badge'}
              </T>
              {m.earned ? (
                <T variant="tiny" color={colors.leaf} style={{ marginTop: space.xs }}>Earned {istDateTime(m.earned_at)}</T>
              ) : (
                <View style={{ marginTop: space.sm }}>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.min(100, ((m.streak_days - m.remaining) / m.streak_days) * 100)}%` }]} />
                  </View>
                  <T variant="tiny" color={colors.slate} style={{ marginTop: space.xs }}>
                    {m.remaining} more {m.remaining === 1 ? 'delivery' : 'deliveries'} in a row
                  </T>
                </View>
              )}
            </View>
            {m.earned ? <Ionicons name="checkmark-circle" size={24} color={colors.leaf} accessibilityLabel="Earned" /> : null}
          </View>
        ))}
      </Section>

      <Section title="Last 14 days">
        {r.history.length === 0 ? (
          <T color={colors.slate}>No deliveries yet. Your first one starts the streak.</T>
        ) : (
          <View style={styles.card}>
            {r.history.map((d, i) => {
              const e = EFFECT[d.effect];
              return (
                <View key={d.date} style={[styles.day, i > 0 && styles.dayDivider]}>
                  <View style={{ flex: 1 }}>
                    <T variant="subheading">{d.label}</T>
                    <T variant="small" color={colors.slate}>{d.reason}</T>
                  </View>
                  <View style={[styles.effect, { backgroundColor: e.bg }]}>
                    <T variant="small" color={e.fg} style={{ fontWeight: '700' }}>{e.label}</T>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Section>

      <Section title="How the streak works">
        <View style={styles.card}>
          <Rule effect="counts" text="Every day your order is delivered." />
          <Rule effect="pauses" text="Skips, vacations and days with no delivery. Also our misses: if the rider is late or can't find you, it isn't your fault." />
          <Rule effect="resets" text="Not enough balance when orders lock at the cutoff, or the rider couldn't hand it over (no one available, gate locked)." />
        </View>
        <T variant="small" color={colors.slate} style={{ marginTop: space.md }}>
          Each milestone pays once. If your streak resets, milestones you already earned stay yours.
        </T>
      </Section>
    </Screen>
  );
}

function Rule({ effect, text }) {
  const e = EFFECT[effect];
  return (
    <View style={styles.rule}>
      <View style={[styles.effect, styles.ruleChip, { backgroundColor: e.bg }]}>
        <T variant="small" color={e.fg} style={{ fontWeight: '700' }}>{e.label}</T>
      </View>
      <T variant="small" style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.ink, borderRadius: radius.hero, padding: space.xl, marginTop: space.sm },
  heroNumber: { fontFamily: fonts.display, fontSize: 72, lineHeight: 76, color: colors.marigold },
  milestone: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, marginBottom: space.sm,
    backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line,
  },
  milestoneEarned: { borderColor: colors.leaf },
  badgeIcon: { fontSize: 34, lineHeight: 40 },
  badgeLocked: { opacity: 0.3 },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.marigold },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.lg },
  day: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md },
  dayDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  effect: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, minWidth: 64, alignItems: 'center' },
  rule: { flexDirection: 'row', gap: space.md, paddingVertical: space.md, alignItems: 'flex-start' },
  ruleChip: { marginTop: 1 },
});
