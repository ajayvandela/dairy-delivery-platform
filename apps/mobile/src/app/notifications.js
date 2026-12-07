// In-app notifications: deliveries, missed stops, low balance, rewards.
// Opening this screen marks them all as read.
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { keys, useNotifications } from '../lib/queries';
import { istDateTime } from '../lib/format';
import { ErrorState, Loading, Screen, T } from '../components/ui';
import { colors, radius, space } from '../theme';

// Icon by notification type; anything unknown gets a plain bell.
const ICON = {
  delivered: ['checkmark-circle', colors.leaf],
  not_delivered: ['close-circle', colors.chilli],
  low_balance_skip: ['wallet', colors.chilli],
  recharge: ['add-circle', colors.leaf],
  milestone: ['trophy', colors.marigold],
};

export default function Notifications() {
  const qc = useQueryClient();
  const list = useNotifications();

  useEffect(() => {
    api('/me/notifications/read', { method: 'POST' })
      .then(() => qc.invalidateQueries({ queryKey: keys.home }))
      .catch(() => {}); // the unread dot just stays; nothing else depends on it
  }, [qc]);

  if (list.isPending) return <Screen edges={['bottom']}><Loading /></Screen>;
  if (list.isError) return <Screen edges={['bottom']}><ErrorState error={list.error} onRetry={list.refetch} /></Screen>;
  const items = list.data.notifications;

  return (
    <Screen edges={['bottom']} onRefresh={list.refetch} refreshing={list.isRefetching}>
      {items.length === 0 ? <T color={colors.slate}>Nothing yet. Delivery updates will show up here.</T> : null}
      {items.map((n) => {
        const [icon, tint] = ICON[n.type] ?? ['notifications', colors.ink];
        return (
          <View key={n.id} style={[styles.item, !n.read_at && styles.unread]}>
            <Ionicons name={icon} size={24} color={tint} />
            <View style={{ flex: 1 }}>
              <T variant="subheading">{n.title}</T>
              <T variant="small" color={colors.slate} style={{ marginTop: 2 }}>{n.body}</T>
              <T variant="tiny" color={colors.slate} style={{ marginTop: space.xs }}>{istDateTime(n.created_at)}</T>
            </View>
          </View>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', gap: space.md, padding: space.lg, marginBottom: space.sm, backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line },
  unread: { borderColor: colors.marigold, backgroundColor: '#FFFCF5' },
});
