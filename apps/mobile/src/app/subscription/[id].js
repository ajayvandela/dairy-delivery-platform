import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api } from '../../lib/api';
import { usePlan, useRefreshPlanData } from '../../lib/queries';
import { dayLabel, rupees } from '../../lib/format';
import { Bottle } from '../../components/Bottle';
import { Banner, Button, ErrorState, Loading, Screen, Section, Stepper, T } from '../../components/ui';
import { colors, space } from '../../theme';

export default function SubscriptionDetail() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const plan = usePlan();
  const refresh = useRefreshPlanData();
  const sub = plan.data?.subscriptions.find((s) => s.id === id);
  const [quantity, setQuantity] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (sub && quantity === null) setQuantity(sub.quantity_from_next_change?.quantity ?? sub.quantity);
  }, [sub, quantity]);

  if (plan.isPending) return <Screen edges={[]}><Loading /></Screen>;
  if (plan.isError) return <Screen edges={[]}><ErrorState error={plan.error} onRetry={plan.refetch} /></Screen>;
  if (!sub) return <Screen edges={[]}><ErrorState error={{ message: 'This subscription has ended.' }} /></Screen>;

  const current = sub.quantity_from_next_change?.quantity ?? sub.quantity;

  async function saveQuantity() {
    setSaving(true);
    try {
      const r = await api(`/me/subscriptions/${sub.id}`, { method: 'PATCH', body: { quantity } });
      await refresh();
      Alert.alert('Quantity updated', r.message);
    } catch (e) {
      Alert.alert("Couldn't update it", e.message);
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    Alert.alert('Cancel this subscription?', `Deliveries of ${sub.product.name} stop from ${plan.data.cutoff.first_editable_label}.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel subscription',
        style: 'destructive',
        onPress: async () => {
          try {
            const r = await api(`/me/subscriptions/${sub.id}`, { method: 'DELETE' });
            await refresh();
            Alert.alert('Cancelled', r.message, [{ text: 'OK', onPress: () => router.back() }]);
          } catch (e) { Alert.alert("Couldn't cancel", e.message); }
        },
      },
    ]);
  }

  return (
    <Screen edges={['bottom']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <Bottle category={sub.product.category} size={56} outline={colors.line} />
        <View style={{ flex: 1 }}>
          <T variant="title">{sub.product.name}</T>
          <T color={colors.slate}>{sub.product.unit_label}, {rupees(sub.product.price_paise)} each</T>
        </View>
      </View>
      <T style={{ marginTop: space.lg }}>{sub.frequency_label}, since {dayLabel(sub.start_date)}.</T>

      <Section title="Quantity each time">
        <Stepper value={quantity ?? current} onChange={setQuantity} />
        {sub.quantity_from_next_change ? (
          <Banner tone="info">
            Already changing from {sub.quantity} to {sub.quantity_from_next_change.quantity} on {dayLabel(sub.quantity_from_next_change.from)}.
          </Banner>
        ) : null}
        <T variant="small" color={colors.slate} style={{ marginTop: space.md }}>
          {plan.data.cutoff.after_cutoff
            ? `Tomorrow is locked, so a change now starts ${plan.data.cutoff.first_editable_label}.`
            : `A change now starts tomorrow, ${plan.data.cutoff.first_editable_label}.`}
        </T>
        <Button title="Save quantity" onPress={saveQuantity} loading={saving} disabled={quantity === current} style={{ marginTop: space.lg }} />
      </Section>

      <Section title="Stop this product">
        <Button title="Cancel subscription" variant="danger" onPress={cancel} />
      </Section>
    </Screen>
  );
}
