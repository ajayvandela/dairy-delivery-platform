// What to pick up at the hub before the route: totals per product, and empties to bring back.
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { dayLabel } from '../../lib/format';
import { useRiderRoute } from '../../offline/route';
import { BottleRow } from '../../components/Bottle';
import { T } from '../../components/ui';
import { radius, rider, space } from '../../theme';

export default function Load() {
  const { day = 'today' } = useLocalSearchParams();
  const route = useRiderRoute(day);
  const r = route.data;
  if (!r) return <View style={styles.screen}><T color={rider.muted} style={{ padding: space.lg }}>Loading…</T></View>;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl * 2 }}>
      <T color={rider.muted}>{dayLabel(r.date)}, {r.stops.length} stops{r.locked ? '' : ' (preview: can change until the cutoff)'}</T>
      <View style={styles.card}>
        {r.load.items.length === 0 ? <T color={rider.muted}>Nothing to load.</T> : null}
        {r.load.items.map((it) => (
          <View key={`${it.name}${it.unit_label}`} style={styles.row}>
            <BottleRow category={it.category} quantity={Math.min(it.quantity, 3)} size={26} />
            <View style={{ flex: 1 }}>
              <T variant="subheading" color={rider.text}>{it.name}</T>
              <T variant="small" color={rider.muted}>{it.unit_label}</T>
            </View>
            <T variant="hero" color={rider.text}>{it.quantity}</T>
          </View>
        ))}
      </View>
      <View style={styles.card}>
        <T variant="subheading" color={rider.text}>Empty bottles to collect</T>
        <T variant="hero" color={rider.accent}>{r.load.bottles_to_collect}</T>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rider.bg },
  card: { marginTop: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: rider.card, gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
});
