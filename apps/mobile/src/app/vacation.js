import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '../lib/api';
import { usePlan, useRefreshPlanData } from '../lib/queries';
import { addDaysTo, dayLabel } from '../lib/format';
import { DayPicker } from '../components/DayPicker';
import { Button, ErrorState, Loading, Screen, Section, Stepper, T } from '../components/ui';
import { colors, space } from '../theme';

export default function Vacation() {
  const router = useRouter();
  const plan = usePlan();
  const refresh = useRefreshPlanData();
  const [start, setStart] = useState(null);
  const [days, setDays] = useState(3);
  const [saving, setSaving] = useState(false);

  const firstOpen = plan.data?.cutoff.first_editable_date;
  useEffect(() => {
    if (firstOpen && !start) setStart(firstOpen);
  }, [firstOpen, start]);

  if (plan.isPending || !start) return <Screen edges={[]}><Loading /></Screen>;
  if (plan.isError) return <Screen edges={[]}><ErrorState error={plan.error} onRetry={plan.refetch} /></Screen>;
  const end = addDaysTo(start, days - 1);

  async function save() {
    setSaving(true);
    try {
      const r = await api('/me/vacations', { method: 'POST', body: { start_date: start, end_date: end } });
      await refresh();
      Alert.alert('Vacation saved', r.message, [{ text: 'OK', onPress: () => router.back() }]);
    } catch (e) {
      Alert.alert("Couldn't save it", e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen edges={['bottom']}>
      <T color={colors.slate}>No deliveries and no charges while you're away. Your streak is paused, not reset.</T>
      <Section title="First day away">
        <DayPicker from={firstOpen} count={30} value={start} onChange={setStart} />
        {plan.data.cutoff.after_cutoff ? (
          <T variant="small" color={colors.slate} style={{ marginTop: space.sm }}>
            Tomorrow is already locked, so the earliest start is {plan.data.cutoff.first_editable_label}.
          </T>
        ) : null}
      </Section>
      <Section title="Number of days">
        <Stepper value={days} onChange={setDays} min={1} max={60} label="Days away" />
      </Section>
      <T variant="subheading" style={{ marginTop: space.xl }}>
        Paused {dayLabel(start)} to {dayLabel(end)}
      </T>
      <T variant="small" color={colors.slate}>Deliveries resume on {dayLabel(addDaysTo(end, 1))}.</T>
      <Button title="Pause deliveries" onPress={save} loading={saving} style={{ marginTop: space.lg }} />
    </Screen>
  );
}
