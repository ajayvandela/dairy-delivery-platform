import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { keys, useHome, useOffers, useRefreshPlanData } from '../../lib/queries';
import { skipDay, undoSkip } from '../../lib/actions';
import { rupees } from '../../lib/format';
import { TomorrowBlock } from '../../components/TomorrowBlock';
import { Banner, Button, ErrorState, LinkText, Loading, Screen, Section, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';

function greeting(name) {
  const hour = Number(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }));
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${name?.split(' ')[0] || 'there'}`;
}

export default function Home() {
  const router = useRouter();
  const home = useHome();
  const offers = useOffers();
  const refresh = useRefreshPlanData();
  const qc = useQueryClient();

  // "Got it" marks only this milestone notification read, so the card goes away.
  const dismissCelebration = async (id) => {
    await api('/me/notifications/read', { method: 'POST', body: { ids: [id] } }).catch(() => {});
    qc.invalidateQueries({ queryKey: keys.home });
  };

  if (home.isPending) return <Screen><Loading /></Screen>;
  if (home.isError) return <Screen><ErrorState error={home.error} onRetry={home.refetch} /></Screen>;
  const h = home.data;
  const intro = offers.data?.intro;

  return (
    <Screen onRefresh={refresh} refreshing={home.isRefetching}>
      <View style={styles.header}>
        <T variant="heading" style={{ flex: 1 }}>{greeting(h.profile.name)}</T>
        <Pressable onPress={() => router.push('/notifications')} accessibilityRole="button" accessibilityLabel={`Notifications${h.unread_notifications ? `, ${h.unread_notifications} unread` : ''}`} hitSlop={12}>
          <Ionicons name="notifications-outline" size={26} color={colors.ink} />
          {h.unread_notifications > 0 ? <View style={styles.dot} /> : null}
        </Pressable>
      </View>

      {h.celebration ? (
        <View style={styles.celebration} accessibilityRole="alert">
          <T variant="heading" color={colors.onInk}>{h.celebration.title}</T>
          <T color={colors.onInkMuted} style={{ marginTop: space.xs }}>{h.celebration.body}</T>
          <View style={styles.celebrationActions}>
            <Button title="See rewards" variant="primary" small onPress={() => router.push('/rewards')} />
            <LinkText title="Got it" color={colors.onInk} onPress={() => dismissCelebration(h.celebration.id)} />
          </View>
        </View>
      ) : null}

      <TomorrowBlock
        home={h}
        onSkip={(date, label) => skipDay({ date, label, onDone: refresh })}
        onUndoSkip={(date) => undoSkip({ date, onDone: refresh })}
        onAddExtra={() => router.push('/addon')}
        onStart={() => router.push('/subscribe')}
        onCutoffPassed={refresh}
      />

      {!h.has_subscription && intro && !intro.joined ? (
        <Banner tone="success" title={intro.name}>{intro.description}. It's applied automatically to your first subscription.</Banner>
      ) : null}
      {intro?.joined && intro.days_left > 0 ? (
        <Banner tone="success" title={`${intro.name}: ${intro.days_left} day${intro.days_left === 1 ? '' : 's'} left`}>
          Your milk is ₹1 a bottle until the offer runs out.
        </Banner>
      ) : null}

      {/* Losing a streak is the sharper message, so it replaces the plain low-balance one. */}
      {h.streak.at_risk ? (
        <Banner tone="error" title={`Your ${h.streak.current}-day streak is at risk`} action={<Button title="Recharge now" variant="primary" small onPress={() => router.push('/recharge')} />}>
          {h.streak.at_risk_message}
        </Banner>
      ) : h.wallet.low_balance ? (
        <Banner tone="warning" title="Low balance" action={<Button title="Recharge now" variant="primary" small onPress={() => router.push('/recharge')} />}>
          {h.wallet.warning}
        </Banner>
      ) : null}

      <Section title="Your streak" action={<LinkText title="Rewards" onPress={() => router.push('/rewards')} />}>
        <View style={styles.streakRow}>
          <T style={styles.streakNumber}>{h.streak.current}</T>
          <View style={{ flex: 1 }}>
            <T variant="subheading">{h.streak.current === 1 ? 'delivery' : 'deliveries'} in a row</T>
            <T variant="small" color={colors.slate}>Vacations and skips pause it. A missed payment resets it.</T>
          </View>
        </View>
        {h.streak.next_milestone ? (
          <View style={{ marginTop: space.md }}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.min(100, (h.streak.current / h.streak.next_milestone.streak_days) * 100)}%` }]} />
            </View>
            <T variant="small" color={colors.slate} style={{ marginTop: space.sm }}>
              {h.streak.next_milestone.remaining} more for {h.streak.next_milestone.badge_icon} {h.streak.next_milestone.name}
              {h.streak.next_milestone.reward_paise ? ` (${rupees(h.streak.next_milestone.reward_paise)} credit)` : ''}
            </T>
          </View>
        ) : null}
        {h.streak.badges.length ? (
          <View style={styles.badges}>
            {h.streak.badges.map((b) => (
              <View key={b.name} style={styles.badge} accessibilityLabel={`Badge: ${b.name}`}>
                <T variant="heading">{b.badge_icon}</T>
                <T variant="tiny" color={colors.slate} style={{ textAlign: 'center' }}>{b.name}</T>
              </View>
            ))}
          </View>
        ) : null}
      </Section>

      <Section title="Wallet">
        <View style={styles.walletRow}>
          <View style={{ flex: 1 }}>
            <T variant="title">{rupees(h.wallet.balance_paise)}</T>
            <T variant="small" color={colors.slate}>
              {h.has_subscription ? `Covers about ${h.wallet.days_covered}${h.wallet.days_covered >= 14 ? '+' : ''} delivery day${h.wallet.days_covered === 1 ? '' : 's'}` : 'Add money before your first delivery'}
            </T>
          </View>
          <Button title="Recharge" variant="outline" small onPress={() => router.push('/recharge')} />
        </View>
      </Section>

      {h.bottles_due > 0 ? (
        <Section title="Glass bottles">
          <T color={colors.slate}>
            You have {h.bottles_due} empty bottle{h.bottles_due === 1 ? '' : 's'} to return. Leave them out and your rider will collect them.
          </T>
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg, marginTop: space.sm },
  dot: { position: 'absolute', top: 1, right: 1, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.chilli, borderWidth: 2, borderColor: colors.milk },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  streakNumber: { fontFamily: 'BricolageGrotesque_700Bold', fontSize: 56, lineHeight: 60, color: colors.ink, minWidth: 56 },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.marigold },
  badges: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  badge: { width: 88, alignItems: 'center', padding: space.sm, borderRadius: radius.control, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  celebration: { backgroundColor: colors.ink, borderRadius: radius.hero, padding: space.xl, marginBottom: space.lg },
  celebrationActions: { flexDirection: 'row', alignItems: 'center', gap: space.xl, marginTop: space.lg },
  walletRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
