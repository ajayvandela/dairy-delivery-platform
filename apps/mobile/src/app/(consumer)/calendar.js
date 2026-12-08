// Month view of every delivery day: delivered, not delivered, skipped or coming up.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCalendar } from '../../lib/queries';
import { dayLabel, monthLabel, parseDate, rupees, shiftMonth } from '../../lib/format';
import { ErrorState, Loading, Screen, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';

const STATUS = {
  delivered: { label: 'Delivered', bg: colors.leaf, fg: '#fff' },
  not_delivered: { label: 'Not delivered', bg: colors.chilli, fg: '#fff' },
  skipped: { label: 'Skipped', bg: colors.marigoldSoft, fg: '#7A4E06', border: colors.marigold },
  scheduled: { label: 'Coming up', bg: colors.surface, fg: colors.ink, border: colors.ink },
};

const REASON = {
  skip: 'You skipped this day.',
  vacation: 'Paused for your vacation.',
  insufficient_balance: 'Skipped: the wallet balance was too low.',
  customer_unavailable: 'The rider could not reach you. You were not charged.',
  gate_locked: 'The gate was locked. You were not charged.',
  address_not_found: 'The rider could not find the address. You were not charged.',
  missed_delivery_window: 'We missed the 7 AM delivery window. You were not charged.',
};

export default function Calendar() {
  const [month, setMonth] = useState(null);
  const cal = useCalendar(month);
  const [selected, setSelected] = useState(null);

  // First load asks for the current month (server decides "today" in IST).
  const data = cal.data;
  const shownMonth = month ?? data?.month;
  if (cal.isPending) return <Screen><Loading /></Screen>;
  if (cal.isError) return <Screen><ErrorState error={cal.error} onRetry={cal.refetch} /></Screen>;

  const byDate = Object.fromEntries(data.days.map((d) => [d.date, d]));
  const [y, m] = shownMonth.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstWeekday = (parseDate(`${shownMonth}-01`).getUTCDay() + 6) % 7; // Monday = 0
  const cells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${shownMonth}-${String(i + 1).padStart(2, '0')}`)];
  const detail = selected ? byDate[selected] : null;

  const counts = data.days.reduce((acc, d) => ({ ...acc, [d.status]: (acc[d.status] || 0) + 1 }), {});

  return (
    <Screen onRefresh={cal.refetch} refreshing={cal.isRefetching}>
      <View style={styles.monthBar}>
        <Pressable onPress={() => { setMonth(shiftMonth(shownMonth, -1)); setSelected(null); }} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </Pressable>
        <T variant="title">{monthLabel(shownMonth)}</T>
        <Pressable onPress={() => { setMonth(shiftMonth(shownMonth, 1)); setSelected(null); }} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={12}>
          <Ionicons name="chevron-forward" size={24} color={colors.ink} />
        </Pressable>
      </View>

      <View style={styles.week}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <T key={i} variant="tiny" color={colors.slate} style={styles.weekday}>{d}</T>)}
      </View>
      <View style={styles.grid}>
        {cells.map((date, i) => {
          if (!date) return <View key={`blank-${i}`} style={styles.cell} />;
          const day = byDate[date];
          const s = day ? STATUS[day.status] : null;
          const isToday = date === data.today;
          return (
            <Pressable
              key={date}
              onPress={() => setSelected(date)}
              accessibilityRole="button"
              accessibilityLabel={`${dayLabel(date)}${s ? `, ${s.label}` : ', no delivery'}`}
              style={styles.cell}
            >
              <View style={[
                styles.dayCircle,
                s && { backgroundColor: s.bg, borderColor: s.border || s.bg },
                isToday && styles.today,
                selected === date && styles.selected,
              ]}>
                <T variant="small" color={s ? s.fg : colors.slate} style={{ fontWeight: s ? '700' : '400' }}>{Number(date.slice(8))}</T>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.legend}>
        {Object.entries(STATUS).map(([key, s]) => (
          <View key={key} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: s.bg, borderColor: s.border || s.bg }]} />
            <T variant="small" color={colors.slate}>{s.label}{counts[key] ? ` (${counts[key]})` : ''}</T>
          </View>
        ))}
      </View>

      {detail ? (
        <View style={styles.detail}>
          <T variant="heading">{dayLabel(detail.date)}</T>
          <T variant="small" color={colors.slate} style={{ marginBottom: space.sm }}>
            {STATUS[detail.status].label}{detail.reason ? `. ${REASON[detail.reason] || ''}` : ''}
          </T>
          {detail.items.map((it, i) => (
            <View key={i} style={styles.detailRow}>
              <T style={{ flex: 1 }}>{it.quantity} × {it.name} {it.unit_label}</T>
              <T>{rupees(it.line_total_paise)}</T>
            </View>
          ))}
          {detail.payable_paise > 0 ? (
            <T variant="subheading" style={{ marginTop: space.sm }}>
              {detail.status === 'delivered' ? 'Charged' : 'Will be charged'} {rupees(detail.payable_paise)}
              {detail.discount_paise > 0 ? ` (saved ${rupees(detail.discount_paise)})` : ''}
            </T>
          ) : null}
        </View>
      ) : selected ? (
        <View style={styles.detail}><T color={colors.slate}>No delivery on {dayLabel(selected)}.</T></View>
      ) : (
        <T variant="small" color={colors.slate} style={{ marginTop: space.lg }}>Tap a day to see what was delivered.</T>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm, marginBottom: space.lg },
  week: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', marginBottom: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 3 },
  dayCircle: { flex: 1, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  today: { borderColor: colors.marigold, borderWidth: 3 },
  selected: { transform: [{ scale: 1.08 }] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legendDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  detail: { marginTop: space.xl, padding: space.lg, backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line },
  detailRow: { flexDirection: 'row', paddingVertical: 4 },
});
