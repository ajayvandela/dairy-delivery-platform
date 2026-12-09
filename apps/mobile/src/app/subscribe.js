import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '../lib/api';
import { useOffers, usePlan, useProducts, useRefreshPlanData } from '../lib/queries';
import { WEEKDAYS, dayLabel, rupees } from '../lib/format';
import { ProductPicker } from '../components/ProductPicker';
import { DayPicker } from '../components/DayPicker';
import { Banner, Button, Chips, ErrorState, Loading, Screen, Section, Stepper, T } from '../components/ui';
import { colors, space } from '../theme';

const FREQUENCIES = [
  { value: 'daily', label: 'Every day' },
  { value: 'alternate_days', label: 'Alternate days' },
  { value: 'weekdays', label: 'Chosen days' },
];

export default function Subscribe() {
  const router = useRouter();
  const products = useProducts();
  const plan = usePlan();
  const offers = useOffers();
  const refresh = useRefreshPlanData();
  const [productId, setProductId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [frequency, setFrequency] = useState('daily');
  const [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5, 6]);
  const [startDate, setStartDate] = useState(null); // null = the first open day
  const [saving, setSaving] = useState(false);

  if (products.isPending || plan.isPending) return <Screen edges={[]}><Loading /></Screen>;
  if (products.isError) return <Screen edges={[]}><ErrorState error={products.error} onRetry={products.refetch} /></Screen>;

  const product = products.data.products.find((p) => p.id === productId);
  const subscribed = (plan.data?.subscriptions || []).map((s) => s.product.id);
  const intro = offers.data?.intro;
  const introApplies = intro && !intro.joined && product?.category === intro.category;
  const perDelivery = product ? product.price_paise * quantity : 0;
  // The strip starts at the first day that isn't locked yet; the server re-checks it.
  const firstOpen = plan.data.cutoff.first_editable_date;
  const start = startDate ?? firstOpen;

  async function save() {
    setSaving(true);
    try {
      const r = await api('/me/subscriptions', {
        method: 'POST',
        body: { product_id: productId, quantity, frequency, weekdays: frequency === 'weekdays' ? weekdays : undefined, start_date: start },
      });
      await refresh();
      Alert.alert(
        'Subscription added',
        r.introOffer ? `${r.message}\n\n${r.introOffer.name} is on: your first ${r.introOffer.days} days of milk are ₹1 a bottle.` : r.message,
        [{ text: 'OK', onPress: () => router.back() }],
      );
    } catch (e) {
      Alert.alert("Couldn't add it", e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen edges={['bottom']}>
      <T color={colors.slate}>Pick one product at a time. You can add more later.</T>
      <View style={{ marginTop: space.lg }}>
        <ProductPicker products={products.data.products} value={productId} onChange={setProductId} exclude={subscribed} />
      </View>

      {product ? (
        <>
          <Section title="How many each time">
            <Stepper value={quantity} onChange={setQuantity} />
          </Section>
          <Section title="How often">
            <Chips options={FREQUENCIES} value={frequency} onChange={setFrequency} />
            {frequency === 'weekdays' ? (
              <View style={{ marginTop: space.md }}>
                <Chips multi options={WEEKDAYS.map((d) => ({ value: d.value, label: d.label }))} value={weekdays} onChange={setWeekdays} />
              </View>
            ) : null}
          </Section>
          <Section title="Starting from">
            <DayPicker from={firstOpen} count={30} value={start} onChange={setStartDate} />
            {plan.data.cutoff.after_cutoff ? (
              <T variant="small" color={colors.slate} style={{ marginTop: space.sm }}>
                Tomorrow is already locked, so the earliest start is {plan.data.cutoff.first_editable_label}.
              </T>
            ) : null}
          </Section>

          {introApplies ? (
            <Banner tone="success" title={intro.name}>
              Your first {intro.days_left} days cost {rupees(intro.unit_price_paise * quantity)} a delivery instead of {rupees(perDelivery)}.
              You save {rupees((perDelivery - intro.unit_price_paise * quantity) * intro.days_left)}.
            </Banner>
          ) : null}

          <View style={{ marginTop: space.xl }}>
            <T variant="subheading">{rupees(perDelivery)} per delivery</T>
            <T variant="small" color={colors.slate} style={{ marginTop: 2 }}>
              Paid from your wallet on each delivered day. Starts {dayLabel(start)}.
            </T>
          </View>
          <Button
            title="Start subscription"
            onPress={save}
            loading={saving}
            disabled={frequency === 'weekdays' && weekdays.length === 0}
            style={{ marginTop: space.lg }}
          />
        </>
      ) : null}
    </Screen>
  );
}
