// Monthly statement: opening and closing balance, totals, and every entry in the month.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useStatement } from '../lib/queries';
import { monthLabel, rupees, shiftMonth } from '../lib/format';
import { EntryRow } from '../components/EntryRow';
import { Divider, ErrorState, Loading, Screen, Section, T } from '../components/ui';
import { colors, radius, space } from '../theme';

export default function Statement() {
  const [month, setMonth] = useState(null); // null = this month, as the server sees it
  const st = useStatement(month);

  if (st.isPending) return <Screen edges={['bottom']}><Loading /></Screen>;
  if (st.isError) return <Screen edges={['bottom']}><ErrorState error={st.error} onRetry={st.refetch} /></Screen>;
  const s = st.data;
  const t = s.totals;

  const rows = [
    ['Recharges', t.recharges_paise],
    [`Deliveries (${t.deliveries_count})`, -t.deliveries_paise],
    ['Bonuses and streak rewards', t.bonuses_and_rewards_paise],
    ['Refunds and credits', t.refunds_and_credits_paise],
  ].filter(([, v]) => v !== 0);

  return (
    <Screen edges={['bottom']} onRefresh={st.refetch} refreshing={st.isRefetching}>
      <View style={styles.monthBar}>
        <Pressable onPress={() => setMonth(shiftMonth(s.month, -1))} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </Pressable>
        <T variant="title">{monthLabel(s.month)}</T>
        <Pressable onPress={() => setMonth(shiftMonth(s.month, 1))} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={12}>
          <Ionicons name="chevron-forward" size={24} color={colors.ink} />
        </Pressable>
      </View>

      <View style={styles.card}>
        <Line label="Opening balance" value={rupees(s.opening_balance_paise)} />
        {rows.map(([label, v]) => <Line key={label} label={label} value={rupees(v, { sign: true })} muted />)}
        <Divider />
        <Line label="Closing balance" value={rupees(s.closing_balance_paise)} bold />
        {t.offer_savings_paise > 0 ? (
          <T variant="small" color={colors.leaf} style={{ marginTop: space.sm }}>
            Offers saved you {rupees(t.offer_savings_paise)} on deliveries this month.
          </T>
        ) : null}
      </View>

      <Section title="Entries">
        {s.entries.length === 0 ? (
          <T color={colors.slate}>Nothing in {monthLabel(s.month)}.</T>
        ) : (
          <View style={styles.card}>
            {s.entries.map((e, i) => (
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

function Line({ label, value, bold, muted }) {
  return (
    <View style={styles.line}>
      <T variant={bold ? 'subheading' : 'body'} color={muted ? colors.slate : colors.text} style={{ flex: 1 }}>{label}</T>
      <T variant={bold ? 'heading' : 'subheading'}>{value}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: space.lg },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
});
