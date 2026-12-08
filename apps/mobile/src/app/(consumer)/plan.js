import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../../lib/api';
import { usePlan, useRefreshPlanData } from '../../lib/queries';
import { undoSkip } from '../../lib/actions';
import { dayLabel, rupees } from '../../lib/format';
import { Bottle } from '../../components/Bottle';
import { Banner, Button, ErrorState, LinkText, Loading, Screen, Section, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';

export default function Plan() {
  const router = useRouter();
  const plan = usePlan();
  const refresh = useRefreshPlanData();

  if (plan.isPending) return <Screen><Loading /></Screen>;
  if (plan.isError) return <Screen><ErrorState error={plan.error} onRetry={plan.refetch} /></Screen>;
  const p = plan.data;

  const cancelVacation = (v) => Alert.alert('End this vacation?', `Deliveries resume from ${p.cutoff.first_editable_label} at the earliest.`, [
    { text: 'Keep it', style: 'cancel' },
    {
      text: 'End vacation',
      onPress: async () => {
        try {
          const r = await api(`/me/vacations/${v.id}`, { method: 'DELETE' });
          await refresh();
          Alert.alert('Vacation updated', r.message);
        } catch (e) { Alert.alert("Couldn't change it", e.message); }
      },
    },
  ]);

  const removeAddon = async (a) => {
    try {
      await api(`/me/addons/${a.id}`, { method: 'DELETE' });
      await refresh();
    } catch (e) { Alert.alert("Couldn't remove it", e.message); }
  };

  return (
    <Screen onRefresh={refresh} refreshing={plan.isRefetching}>
      <T variant="title" style={{ marginTop: space.sm }}>My plan</T>
      <Banner tone={p.cutoff.after_cutoff ? 'warning' : 'info'}>
        {p.cutoff.after_cutoff
          ? `Tomorrow is locked. Changes you make now start ${p.cutoff.first_editable_label}.`
          : `Changes made before ${p.cutoff.time} tonight start tomorrow, ${p.cutoff.first_editable_label}.`}
      </Banner>

      <Section title="Every morning" action={<LinkText title="Add a product" onPress={() => router.push('/subscribe')} />}>
        {p.subscriptions.length === 0 ? (
          <View style={styles.empty}>
            <T color={colors.slate}>You don't have a subscription yet.</T>
            <Button title="Choose what to get" onPress={() => router.push('/subscribe')} style={{ marginTop: space.md }} />
          </View>
        ) : p.subscriptions.map((s) => (
          <Pressable key={s.id} onPress={() => router.push(`/subscription/${s.id}`)} style={styles.row} accessibilityRole="button" accessibilityLabel={`${s.product.name} ${s.product.unit_label}, ${s.quantity} each time, ${s.frequency_label}`}>
            <View style={styles.glyph}><Bottle category={s.product.category} size={34} outline={colors.line} /></View>
            <View style={{ flex: 1 }}>
              <T variant="subheading">{s.product.name} {s.product.unit_label}</T>
              <T variant="small" color={colors.slate}>{s.quantity} × {s.frequency_label}{s.start_date > p.cutoff.first_editable_date ? `, starts ${dayLabel(s.start_date)}` : ''}</T>
              {s.quantity_from_next_change ? (
                <T variant="small" color={colors.ink} style={{ fontWeight: '600' }}>
                  Changes to {s.quantity_from_next_change.quantity} from {dayLabel(s.quantity_from_next_change.from)}
                </T>
              ) : null}
            </View>
            <T variant="subheading">{rupees(s.product.price_paise * s.quantity)}</T>
            <Ionicons name="chevron-forward" size={18} color={colors.slate} />
          </Pressable>
        ))}
      </Section>

      <View style={styles.actionsRow}>
        <Button title="Plan a vacation" variant="outline" style={{ flex: 1 }} onPress={() => router.push('/vacation')} />
        <Button title="Extra for one day" variant="outline" style={{ flex: 1 }} onPress={() => router.push('/addon')} />
      </View>

      {p.vacations.length ? (
        <Section title="Vacations">
          {p.vacations.map((v) => (
            <View key={v.id} style={styles.row}>
              <Ionicons name="airplane-outline" size={22} color={colors.ink} />
              <T style={{ flex: 1 }}>{dayLabel(v.start_date)} to {dayLabel(v.end_date)}</T>
              <LinkText title="End" onPress={() => cancelVacation(v)} />
            </View>
          ))}
        </Section>
      ) : null}

      {p.skips.length ? (
        <Section title="Skipped days">
          {p.skips.map((s) => (
            <View key={s.date} style={styles.row}>
              <Ionicons name="remove-circle-outline" size={22} color={colors.marigold} />
              <T style={{ flex: 1 }}>{s.label}</T>
              {s.can_undo ? <LinkText title="Undo" onPress={() => undoSkip({ date: s.date, onDone: refresh })} /> : <T variant="small" color={colors.slate}>Locked</T>}
            </View>
          ))}
        </Section>
      ) : null}

      {p.addons.length ? (
        <Section title="One-time extras">
          {p.addons.map((a) => (
            <View key={a.id} style={styles.row}>
              <View style={styles.glyph}><Bottle category={a.category} size={28} outline={colors.line} /></View>
              <View style={{ flex: 1 }}>
                <T>{a.quantity} × {a.product_name} {a.unit_label}</T>
                <T variant="small" color={colors.slate}>{dayLabel(a.delivery_date)}</T>
              </View>
              {a.can_cancel ? <LinkText title="Remove" onPress={() => removeAddon(a)} /> : <T variant="small" color={colors.slate}>Locked</T>}
            </View>
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, minHeight: 56 },
  glyph: { width: 36, alignItems: 'center' },
  empty: { padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line },
  actionsRow: { flexDirection: 'row', gap: space.md, marginTop: space.xl },
});
