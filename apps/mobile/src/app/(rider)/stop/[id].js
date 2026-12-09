// One stop: where it is, what to hand over, the customer's instruction, and the two big
// buttons. A tap is saved on the phone at once and synced later (see offline/store.js).
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { instructionLabel, istTime } from '../../../lib/format';
import { askLocationPermission, proofLocation } from '../../../lib/location';
import { useRiderQueue } from '../../../offline/store';
import { FAILURE_LABEL, REJECTION_TEXT, serverNow, stopKey, stopView, useRiderRoute } from '../../../offline/route';
import { BottleRow } from '../../../components/Bottle';
import { T } from '../../../components/ui';
import { radius, rider, space } from '../../../theme';

const REASONS = ['customer_unavailable', 'gate_locked', 'address_not_found'];

export default function Stop() {
  const { id, day } = useLocalSearchParams();
  const router = useRouter();
  const route = useRiderRoute(day);
  const actions = useRiderQueue((s) => s.actions);
  const syncing = useRiderQueue((s) => s.syncing);
  const [bottles, setBottles] = useState(0);
  const [askReason, setAskReason] = useState(false);
  const [saving, setSaving] = useState(false);

  const r = route.data;
  const stop = r?.stops.find((s) => stopKey(s) === id);
  const canMark = Boolean(stop?.id) && r?.day === 'today';

  // Ask for location once, before the first tap, so marking a stop never waits on a dialog.
  useEffect(() => {
    if (canMark) askLocationPermission();
  }, [canMark]);

  if (!stop) {
    return <View style={styles.screen}><T color={rider.muted} style={{ padding: space.lg }}>This stop is no longer on the route.</T></View>;
  }

  const v = stopView(stop, actions);
  const index = r.stops.indexOf(stop);
  const closed = serverNow() >= Date.parse(r.lockout_at);

  async function mark(type, reason) {
    if (closed) {
      Alert.alert('Route closed', `Stops can't be marked after ${istTime(r.lockout_at)}.`);
      return;
    }
    setSaving(true);
    const location = await proofLocation(); // a few seconds at most; saved without GPS if none
    await useRiderQueue.getState().enqueue({
      deliveryId: stop.id,
      type,
      payload: { reason, bottles_collected: type === 'mark_delivered' ? bottles : 0, ...(location || {}) },
    });
    setSaving(false);
    router.back();
  }

  async function undo() {
    const ok = await useRiderQueue.getState().undo(v.local.client_action_id);
    if (!ok) Alert.alert('Already sending', 'This was just sent to the server, so it can no longer be undone.');
  }

  function navigate() {
    const destination = stop.lat != null ? `${stop.lat},${stop.lng}` : encodeURIComponent(stop.address);
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`);
  }

  const rejection = v.rejected || (v.local?.state === 'rejected' ? v.local.reason : null);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl * 2 }}>
      <T variant="small" color={rider.muted}>Stop {index + 1} of {r.stops.length}</T>
      <T variant="title" color={rider.text}>{stop.customer.name}</T>
      <T color={rider.text} style={{ marginTop: space.xs }}>{stop.address}</T>

      <View style={styles.row}>
        <BigLink icon="navigate" label="Navigate" onPress={navigate} />
        {stop.customer.phone ? <BigLink icon="call" label="Call" onPress={() => Linking.openURL(`tel:${stop.customer.phone}`)} /> : null}
      </View>

      <View style={[styles.card, { borderColor: rider.accent, borderWidth: 2 }]}>
        <T variant="heading" color={rider.accent}>{instructionLabel(stop.instruction)}</T>
        {stop.note ? <T color={rider.text} style={{ marginTop: space.xs }}>"{stop.note}"</T> : null}
      </View>

      <View style={styles.card}>
        <T variant="small" color={rider.muted}>Hand over</T>
        {stop.items.map((it) => (
          <View key={`${it.name}${it.unit_label}`} style={styles.item}>
            <BottleRow category={it.category} quantity={it.quantity} size={26} />
            <T variant="subheading" color={rider.text} style={{ flex: 1 }}>{it.quantity} × {it.name}</T>
            <T variant="small" color={rider.muted}>{it.unit_label}</T>
          </View>
        ))}
        {stop.bottles_to_collect > 0 ? (
          <T variant="small" color={rider.text} style={{ marginTop: space.sm }}>
            {stop.bottles_to_collect} empty bottle{stop.bottles_to_collect === 1 ? '' : 's'} to collect
          </T>
        ) : null}
      </View>

      {rejection ? (
        <View style={[styles.card, { borderColor: rider.bad, borderWidth: 2 }]}>
          <T variant="subheading" color={rider.bad}>The server did not accept the last tap</T>
          <T color={rider.text}>{REJECTION_TEXT[rejection] || rejection}</T>
        </View>
      ) : null}

      {!canMark ? (
        <T color={rider.muted} style={{ marginTop: space.xl }}>
          Preview only. You can mark this stop on the delivery morning.
        </T>
      ) : v.kind !== 'open' ? (
        <View style={[styles.card, { marginTop: space.xl }]}>
          <T variant="heading" color={v.kind === 'delivered' ? rider.ok : rider.bad}>
            {v.kind === 'delivered' ? 'Delivered' : `Not delivered: ${FAILURE_LABEL[v.reason] || v.reason}`}
          </T>
          <T color={rider.muted}>
            {v.pending ? 'Saved on this phone, waiting to sync.' : v.at ? `Marked at ${istTime(v.at)}.` : ''}
          </T>
          {v.pending && v.local ? (
            <Pressable onPress={undo} disabled={syncing} accessibilityRole="button" style={[styles.secondary, { marginTop: space.md, opacity: syncing ? 0.5 : 1 }]}>
              <T variant="subheading" color={rider.text}>Undo (not sent yet)</T>
            </Pressable>
          ) : null}
        </View>
      ) : closed ? (
        <T color={rider.bad} style={{ marginTop: space.xl }}>
          Closed at {istTime(r.lockout_at)}. Stops can't be marked after the lockout.
        </T>
      ) : (
        <View style={{ marginTop: space.xl }}>
          {stop.bottles_to_collect > 0 ? (
            <View style={styles.bottles}>
              <T variant="subheading" color={rider.text} style={{ flex: 1 }}>Empties collected</T>
              <StepButton icon="remove" onPress={() => setBottles((b) => Math.max(0, b - 1))} label="One fewer bottle" />
              <T variant="title" color={rider.text} style={{ minWidth: 44, textAlign: 'center' }}>{bottles}</T>
              <StepButton icon="add" onPress={() => setBottles((b) => Math.min(20, b + 1))} label="One more bottle" />
            </View>
          ) : null}

          <Pressable
            onPress={() => mark('mark_delivered')}
            disabled={saving}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primary, { opacity: saving ? 0.6 : pressed ? 0.85 : 1 }]}
          >
            <Ionicons name="checkmark-circle" size={30} color={rider.bg} />
            <T variant="title" color={rider.bg}>{saving ? 'Saving…' : 'Delivered'}</T>
          </Pressable>

          {!askReason ? (
            <Pressable onPress={() => setAskReason(true)} disabled={saving} accessibilityRole="button" style={[styles.secondary, { borderColor: rider.bad }]}>
              <T variant="heading" color={rider.bad}>Not delivered</T>
            </Pressable>
          ) : (
            <View style={{ marginTop: space.md, gap: space.sm }}>
              <T variant="subheading" color={rider.text}>Why not?</T>
              {REASONS.map((reason) => (
                <Pressable key={reason} onPress={() => mark('mark_not_delivered', reason)} disabled={saving} accessibilityRole="button" style={[styles.secondary, { borderColor: rider.bad, marginTop: 0 }]}>
                  <T variant="heading" color={rider.text}>{FAILURE_LABEL[reason]}</T>
                </Pressable>
              ))}
              <Pressable onPress={() => setAskReason(false)} accessibilityRole="button" style={{ padding: space.md, alignItems: 'center' }}>
                <T color={rider.muted}>Cancel</T>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

function BigLink({ icon, label, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.link}>
      <Ionicons name={icon} size={22} color={rider.text} />
      <T variant="subheading" color={rider.text}>{label}</T>
    </Pressable>
  );
}

function StepButton({ icon, onPress, label }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.step}>
      <Ionicons name={icon} size={26} color={rider.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rider.bg },
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.lg },
  link: { flex: 1, flexDirection: 'row', gap: space.sm, alignItems: 'center', justifyContent: 'center', minHeight: 56, borderRadius: radius.control, backgroundColor: rider.card },
  card: { marginTop: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: rider.card },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  bottles: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, marginBottom: space.md, borderRadius: radius.card, backgroundColor: rider.card },
  step: { width: 52, height: 52, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: rider.cardActive },
  primary: { flexDirection: 'row', gap: space.md, alignItems: 'center', justifyContent: 'center', minHeight: 80, borderRadius: radius.card, backgroundColor: rider.ok },
  secondary: { minHeight: 64, alignItems: 'center', justifyContent: 'center', borderRadius: radius.card, borderWidth: 2, borderColor: rider.line, marginTop: space.md },
});
