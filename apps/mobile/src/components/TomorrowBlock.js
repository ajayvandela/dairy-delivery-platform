// The one bold element of the app: what arrives next, and how long the customer has to
// change it. The countdown is display only; the server decides what is locked.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BottleRow } from './Bottle';
import { Button, T } from './ui';
import { colors, radius, space } from '../theme';
import { countdown, rupees } from '../lib/format';

function relativeDay(date, today, tomorrow, label) {
  if (date === today) return 'Today';
  if (date === tomorrow) return 'Tomorrow';
  return label.split(',')[0]; // "Thu"
}

export function TomorrowBlock({ home, onSkip, onUndoSkip, onAddExtra, onStart, onCutoffPassed }) {
  const { next_delivery: next, cutoff, today, tomorrow, tomorrow_status: tomorrowStatus } = home;
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const msLeft = new Date(cutoff.next_cutoff_at).getTime() - now;
  useEffect(() => {
    if (msLeft <= 0) onCutoffPassed?.();
  }, [msLeft <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!home.has_subscription) {
    return (
      <View style={styles.block}>
        <T variant="title" color={colors.onInk}>Start your morning milk</T>
        <T color={colors.onInkMuted} style={{ marginTop: space.sm }}>
          Pick what you'd like each morning. Orders placed before {cutoff.time} arrive the next day between 5 and 7 AM.
        </T>
        <Button title="Choose what to get" variant="accent" onPress={onStart} style={{ marginTop: space.xl }} />
      </View>
    );
  }

  const tomorrowSkipped = tomorrowStatus === 'skipped';
  const editable = next && !next.locked;
  const left = countdown(msLeft);

  return (
    <View style={styles.block}>
      {tomorrowSkipped && next?.date !== tomorrow ? (
        <View style={styles.skippedNote}>
          <T variant="small" color={colors.ink} style={{ fontWeight: '600' }}>
            Tomorrow is skipped.{!cutoff.after_cutoff ? '' : ' It locked at the cutoff.'}
          </T>
          {!cutoff.after_cutoff ? <Button title="Undo" small variant="outline" onPress={() => onUndoSkip(tomorrow)} style={{ backgroundColor: colors.surface }} /> : null}
        </View>
      ) : null}

      {next ? (
        <>
          <T variant="hero" color={colors.onInk}>{relativeDay(next.date, today, tomorrow, next.label)}</T>
          <T color={colors.onInkMuted}>{next.label}</T>

          <View style={{ marginTop: space.lg, gap: space.md }}>
            {next.items.map((item, i) => (
              <View key={`${item.product_id}-${i}`} style={styles.item}>
                <BottleRow category={item.category} quantity={item.quantity} size={30} />
                <View style={{ flex: 1 }}>
                  <T variant="subheading" color={colors.onInk}>{item.quantity} × {item.name}</T>
                  <T variant="small" color={colors.onInkMuted}>{item.unit_label}{item.source === 'addon' ? ', one-time extra' : ''}</T>
                </View>
                <T variant="subheading" color={colors.onInk}>{rupees(item.line_total_paise)}</T>
              </View>
            ))}
          </View>

          <View style={styles.totalRow}>
            <View>
              <T variant="small" color={colors.onInkMuted}>From your wallet</T>
              <T variant="title" color={colors.onInk}>{rupees(next.payable_paise)}</T>
            </View>
            {next.discount_paise > 0 ? (
              <View style={styles.saving}><T variant="small" color={colors.ink} style={{ fontWeight: '700' }}>You save {rupees(next.discount_paise)}</T></View>
            ) : null}
          </View>

          <View style={styles.lockLine}>
            {editable ? (
              <T variant="small" color={colors.marigold} style={{ fontWeight: '600' }}>
                {left ? `Changes close in ${left}, at ${cutoff.time} tonight.` : 'Changes are closing now.'}
              </T>
            ) : (
              <T variant="small" color={colors.onInkMuted}>
                Locked at {cutoff.time}. Your rider brings it between 5 and 7 AM.
              </T>
            )}
          </View>

          <View style={styles.actions}>
            <Button
              title={editable ? 'Skip this day' : `Skip ${cutoff.first_editable_label.split(',')[0]}`}
              variant="onInk"
              small
              style={{ flex: 1 }}
              onPress={() => onSkip(editable ? next.date : cutoff.first_editable_date, editable ? relativeDay(next.date, today, tomorrow, next.label).toLowerCase() : cutoff.first_editable_label)}
            />
            <Button title="Add an extra" variant="accent" small style={{ flex: 1 }} onPress={onAddExtra} />
          </View>
        </>
      ) : (
        <>
          <T variant="title" color={colors.onInk}>No deliveries coming up</T>
          <T color={colors.onInkMuted} style={{ marginTop: space.sm }}>You're on a break or every upcoming day is skipped. Check My plan to resume.</T>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.ink, borderRadius: radius.hero, padding: space.xl },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  totalRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: space.xl, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(243,246,250,0.25)' },
  saving: { backgroundColor: colors.marigold, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 6 },
  lockLine: { marginTop: space.md },
  actions: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  skippedNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, backgroundColor: colors.marigoldSoft, borderRadius: radius.control, padding: space.md, marginBottom: space.lg },
});
