import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '../lib/api';
import { usePlan, useProducts, useRefreshPlanData } from '../lib/queries';
import { dayLabel, rupees } from '../lib/format';
import { DayPicker } from '../components/DayPicker';
import { ProductPicker } from '../components/ProductPicker';
import { Button, ErrorState, Loading, Screen, Section, Stepper, T } from '../components/ui';
import { colors, space } from '../theme';

export default function Addon() {
  const router = useRouter();
  const products = useProducts();
  const plan = usePlan();
  const refresh = useRefreshPlanData();
  const [productId, setProductId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [date, setDate] = useState(null);
  const [saving, setSaving] = useState(false);

  const firstOpen = plan.data?.cutoff.first_editable_date;
  useEffect(() => {
    if (firstOpen && !date) setDate(firstOpen);
  }, [firstOpen, date]);

  if (products.isPending || plan.isPending || !date) return <Screen edges={[]}><Loading /></Screen>;
  if (products.isError) return <Screen edges={[]}><ErrorState error={products.error} onRetry={products.refetch} /></Screen>;
  const product = products.data.products.find((p) => p.id === productId);

  async function save() {
    setSaving(true);
    try {
      const r = await api('/me/addons', { method: 'POST', body: { product_id: productId, quantity, date } });
      await refresh();
      Alert.alert('Added', r.message, [{ text: 'OK', onPress: () => router.back() }]);
    } catch (e) {
      Alert.alert("Couldn't add it", e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen edges={['bottom']}>
      <T color={colors.slate}>Something extra with one morning's delivery, like a curd for guests.</T>
      <Section title="Which day">
        <DayPicker from={firstOpen} count={7} value={date} onChange={setDate} />
        {plan.data.cutoff.after_cutoff ? (
          <T variant="small" color={colors.slate} style={{ marginTop: space.sm }}>
            Tomorrow's order locked at {plan.data.cutoff.time}, so the earliest is {plan.data.cutoff.first_editable_label}.
          </T>
        ) : null}
      </Section>
      <Section title="What">
        <ProductPicker products={products.data.products} value={productId} onChange={setProductId} />
      </Section>
      {product ? (
        <View>
          <Section title="How many">
            <Stepper value={quantity} onChange={setQuantity} />
          </Section>
          <T variant="subheading" style={{ marginTop: space.xl }}>
            {rupees(product.price_paise * quantity)} on {dayLabel(date)}
          </T>
          <T variant="small" color={colors.slate}>Charged from your wallet when it's delivered.</T>
          <Button title="Add to that delivery" onPress={save} loading={saving} style={{ marginTop: space.lg }} />
        </View>
      ) : null}
    </Screen>
  );
}
