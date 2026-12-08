// Wallet: balance, what offers have saved, and every credit and debit.
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useWallet } from '../../lib/queries';
import { rupees } from '../../lib/format';
import { EntryRow } from '../../components/EntryRow';
import { Button, Divider, ErrorState, LinkText, Loading, Screen, Section, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';

export default function Wallet() {
  const router = useRouter();
  const wallet = useWallet();

  if (wallet.isPending) return <Screen><Loading /></Screen>;
  if (wallet.isError) return <Screen><ErrorState error={wallet.error} onRetry={wallet.refetch} /></Screen>;
  const w = wallet.data;

  return (
    <Screen onRefresh={wallet.refetch} refreshing={wallet.isRefetching}>
      <View style={styles.hero}>
        <T variant="small" color={colors.onInkMuted}>Wallet balance</T>
        <T variant="hero" color={colors.onInk} style={{ marginTop: space.xs }}>{rupees(w.balance_paise)}</T>
        {w.total_saved_paise > 0 ? (
          <T variant="small" color={colors.marigold} style={{ marginTop: space.sm }}>
            You've saved {rupees(w.total_saved_paise)} with offers and rewards
          </T>
        ) : null}
        <Button title="Add money" variant="accent" onPress={() => router.push('/recharge')} style={{ marginTop: space.lg }} />
      </View>

      <Section title="Activity" action={<LinkText title="Monthly statement" onPress={() => router.push('/statement')} />}>
        {w.entries.length === 0 ? (
          <T color={colors.slate}>No activity yet. Add money to get your first delivery.</T>
        ) : (
          <View style={styles.list}>
            {w.entries.map((e, i) => (
              <View key={e.id}>
                {i > 0 ? <Divider /> : null}
                <EntryRow entry={e} />
              </View>
            ))}
          </View>
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.ink, borderRadius: radius.hero, padding: space.xl, marginTop: space.sm },
  list: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.lg, paddingVertical: space.sm },
});
