// The rider's route: today's stops to deliver (or tomorrow's preview), progress, the
// lockout countdown and whether there is a connection / anything waiting to sync.
import { useEffect, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/auth';
import { queryClient } from '../../lib/queryClient';
import { countdown, dayLabel, istDateTime, istTime } from '../../lib/format';
import { cacheClear, useRiderQueue } from '../../offline/store';
import { serverNow, statusText, stopKey, stopView, useRiderRoute } from '../../offline/route';
import { Button, T } from '../../components/ui';
import { radius, rider, space } from '../../theme';

export default function RiderRoute() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const [day, setDay] = useState('today');
  const route = useRiderRoute(day);
  const actions = useRiderQueue((s) => s.actions);
  const queued = actions.filter((a) => a.state === 'queued').length;

  function signOut() {
    if (queued > 0) {
      Alert.alert('Not synced yet', `${queued} stop${queued === 1 ? '' : 's'} marked on this phone haven't reached the server. Connect to the internet and wait for them to sync first.`);
      return;
    }
    Alert.alert('Sign out?', '', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await cacheClear();
          await useAuth.getState().signOut();
          queryClient.clear();
          router.replace('/login');
        },
      },
    ]);
  }

  const r = route.data;
  const routeName = r?.routes.map((x) => x.name).join(' + ') || 'No route assigned';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl * 2 }}
        refreshControl={<RefreshControl refreshing={route.isRefetching} onRefresh={() => { useRiderQueue.getState().sync(); route.refetch(); }} tintColor={rider.text} />}
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <T variant="small" color={rider.muted}>{user?.name}</T>
            <T variant="title" color={rider.text}>{routeName}</T>
          </View>
          <Pressable onPress={signOut} accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={12}>
            <Ionicons name="log-out-outline" size={26} color={rider.muted} />
          </Pressable>
        </View>

        <SyncBar queued={queued} />

        <View style={styles.segment} accessibilityRole="tablist">
          {['today', 'tomorrow'].map((d) => (
            <Pressable key={d} onPress={() => setDay(d)} accessibilityRole="tab" accessibilityState={{ selected: day === d }} style={[styles.segmentItem, day === d && styles.segmentOn]}>
              <T variant="subheading" color={day === d ? rider.bg : rider.text}>{d === 'today' ? 'Today' : 'Tomorrow'}</T>
            </Pressable>
          ))}
        </View>

        {route.isPending ? <T color={rider.muted} style={{ marginTop: space.xl }}>Loading your route…</T> : null}
        {route.isError ? (
          <View style={{ marginTop: space.xl }}>
            <T color={rider.bad}>{route.error.message}</T>
            <Button title="Try again" variant="onInk" onPress={() => route.refetch()} style={{ marginTop: space.md }} />
          </View>
        ) : null}

        {r ? (
          <>
            {r.fromCache ? (
              <T variant="small" color={rider.accent} style={{ marginTop: space.md }}>
                Offline: showing the route saved at {istDateTime(r.saved_at)}.
              </T>
            ) : null}
            <T variant="small" color={rider.muted} style={{ marginTop: space.lg }}>{dayLabel(r.date)}</T>
            {day === 'today' ? <TodayStatus route={r} actions={actions} /> : <TomorrowStatus route={r} />}

            <Pressable onPress={() => router.push({ pathname: '/load', params: { day } })} accessibilityRole="button" style={styles.loadRow}>
              <Ionicons name="cube-outline" size={22} color={rider.text} />
              <T variant="subheading" color={rider.text} style={{ flex: 1 }}>
                Load: {r.load.items.reduce((n, i) => n + i.quantity, 0)} items, {r.load.bottles_to_collect} empties to collect
              </T>
              <Ionicons name="chevron-forward" size={20} color={rider.muted} />
            </Pressable>

            {r.stops.length === 0 ? (
              <T color={rider.muted} style={{ marginTop: space.xl }}>
                {r.routes.length ? 'No deliveries on this day.' : 'You have no route yet. Ask the hub manager to assign one.'}
              </T>
            ) : null}
            <StopList route={r} actions={actions} onOpen={(key) => router.push({ pathname: '/stop/[id]', params: { id: key, day } })} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function SyncBar({ queued }) {
  const { online, syncing, lastError } = useRiderQueue();
  const tone = !online ? rider.bad : queued > 0 ? rider.accent : rider.ok;
  const text = !online
    ? `Offline${queued ? `: ${queued} waiting to sync` : ''}. Keep marking stops; they'll sync when you're back online.`
    : syncing ? `Syncing ${queued}…`
      : queued > 0 ? `${queued} waiting to sync${lastError ? ` (${lastError})` : ''}`
        : 'Online. Everything is synced.';
  return (
    <View style={[styles.syncBar, { borderColor: tone }]} accessibilityLiveRegion="polite">
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <T variant="small" color={rider.text} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

// Progress and the lockout countdown (server time, so changing the phone clock doesn't help).
function TodayStatus({ route, actions }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);

  const views = route.stops.map((s) => stopView(s, actions));
  const done = views.filter((v) => v.kind !== 'open').length;
  const left = Date.parse(route.lockout_at) - serverNow();

  return (
    <View style={styles.card}>
      <T variant="hero" color={rider.text}>{done} of {route.stops.length}</T>
      <T color={rider.muted}>stops done</T>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${route.stops.length ? (done / route.stops.length) * 100 : 0}%` }]} />
      </View>
      <T variant="subheading" color={left > 0 ? rider.accent : rider.bad} style={{ marginTop: space.md }}>
        {left > 0
          ? `Mark stops by ${istTime(route.lockout_at)}: ${countdown(left)} left`
          : `Closed at ${istTime(route.lockout_at)}. Open stops count as missed.`}
      </T>
    </View>
  );
}

function TomorrowStatus({ route }) {
  return (
    <View style={styles.card}>
      <T variant="heading" color={rider.text}>{route.stops.length} stops</T>
      <T color={route.locked ? rider.ok : rider.accent} style={{ marginTop: space.xs }}>
        {route.locked
          ? 'Final. Orders locked at the cutoff.'
          : `Preview. Customers can still change orders until ${istTime(route.cutoff_at)} tonight.`}
      </T>
      {route.counts.skipped ? <T variant="small" color={rider.muted} style={{ marginTop: space.xs }}>{route.counts.skipped} customer{route.counts.skipped === 1 ? '' : 's'} skipping.</T> : null}
    </View>
  );
}

function StopList({ route, actions, onOpen }) {
  const views = route.stops.map((s) => stopView(s, actions));
  const next = views.findIndex((v) => v.kind === 'open'); // highlight the next stop to do

  return (
    <View style={{ marginTop: space.lg, gap: space.sm }}>
      {route.stops.map((s, i) => {
        const v = views[i];
        const isNext = route.day === 'today' && i === next;
        return (
          <Pressable
            key={stopKey(s)}
            onPress={() => onOpen(stopKey(s))}
            accessibilityRole="button"
            accessibilityLabel={`Stop ${i + 1}, ${s.customer.name}, ${statusText(v)}`}
            style={({ pressed }) => [styles.stop, isNext && styles.stopNext, pressed && { opacity: 0.8 }]}
          >
            <View style={[styles.seq, v.kind === 'delivered' && { backgroundColor: rider.ok }, v.kind === 'not_delivered' && { backgroundColor: rider.bad }]}>
              {v.kind === 'open'
                ? <T variant="subheading" color={rider.text}>{i + 1}</T>
                : <Ionicons name={v.kind === 'delivered' ? 'checkmark' : 'close'} size={22} color={rider.bg} />}
            </View>
            <View style={{ flex: 1 }}>
              <T variant="subheading" color={rider.text}>{s.customer.name}</T>
              <T variant="small" color={rider.muted} numberOfLines={1}>{s.address}</T>
              <T variant="small" color={rider.text} numberOfLines={1}>{s.items.map((it) => `${it.quantity} × ${it.name}`).join(', ')}</T>
              {v.kind !== 'open' || v.rejected ? (
                <T variant="tiny" color={v.rejected ? rider.bad : v.pending ? rider.accent : rider.muted} style={{ marginTop: 2 }}>{statusText(v)}</T>
              ) : null}
            </View>
            {isNext ? <T variant="small" color={rider.accent} style={{ fontWeight: '700' }}>Next</T> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rider.bg },
  header: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm },
  syncBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.lg, padding: space.md, borderRadius: radius.control, borderWidth: 1, backgroundColor: rider.card },
  dot: { width: 10, height: 10, borderRadius: 5 },
  segment: { flexDirection: 'row', marginTop: space.lg, backgroundColor: rider.card, borderRadius: radius.control, padding: 4 },
  segmentItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control - 4 },
  segmentOn: { backgroundColor: rider.text },
  card: { marginTop: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: rider.card },
  track: { height: 10, borderRadius: radius.pill, backgroundColor: rider.line, overflow: 'hidden', marginTop: space.md },
  fill: { height: 10, borderRadius: radius.pill, backgroundColor: rider.ok },
  loadRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: rider.card },
  stop: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: 76, borderRadius: radius.card, backgroundColor: rider.card, borderWidth: 2, borderColor: 'transparent' },
  stopNext: { borderColor: rider.accent },
  seq: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: rider.cardActive },
});
