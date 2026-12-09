// Settings: the order cutoff, the rider lockout, and two related allowances.
import { useEffect, useState } from 'react';
import { Alert, Button, Group, List, NumberInput, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { clockLabel } from '../lib/format';
import { fail } from '../lib/notify';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';

const hhmm = (t) => String(t || '').slice(0, 5);

export default function Settings() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['settings'], queryFn: () => api('/admin/settings') });
  const [form, setForm] = useState(null);
  const [notes, setNotes] = useState(null);

  useEffect(() => {
    if (query.data && !form) {
      const s = query.data.settings;
      setForm({ cutoff: hhmm(s.order_cutoff_time), lockout: hhmm(s.rider_lockout_time), grace: s.late_sync_grace_minutes, lowDays: s.low_balance_warning_days });
    }
  }, [query.data, form]);

  const save = useMutation({
    mutationFn: () => api('/admin/settings', {
      method: 'PUT',
      body: { order_cutoff_time: form.cutoff, rider_lockout_time: form.lockout, late_sync_grace_minutes: Number(form.grace), low_balance_warning_days: Number(form.lowDays) },
    }),
    onSuccess: (r) => {
      setNotes(r.notes);
      ['settings', 'dashboard', 'demand'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => fail(e),
  });

  if (query.isPending || !form) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.currentTarget ? v.currentTarget.value : v }));

  return (
    <>
      <PageHeader title="Settings" subtitle="All times are India time (IST). Changes apply as soon as you save." />
      <div className="panel" style={{ padding: 28, maxWidth: 760 }}>
        <Stack component="form" onSubmit={(e) => { e.preventDefault(); setNotes(null); save.mutate(); }} gap="lg">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xl">
            <div>
              <TextInput type="time" label="Order cutoff" required value={form.cutoff} onChange={set('cutoff')} />
              <Text size="sm" c="dimmed" mt={6}>
                Tomorrow's orders lock at {clockLabel(form.cutoff)} tonight. Customers' changes after that apply from the day after. A day that is already locked stays locked.
              </Text>
            </div>
            <div>
              <TextInput type="time" label="Rider lockout" required value={form.lockout} onChange={set('lockout')} />
              <Text size="sm" c="dimmed" mt={6}>
                Riders can't mark a stop after {clockLabel(form.lockout)}. Stops still open then count as missed and aren't charged.
              </Text>
            </div>
            <div>
              <NumberInput label="Late sync allowance (minutes)" min={0} max={720} value={form.grace} onChange={set('grace')} />
              <Text size="sm" c="dimmed" mt={6}>
                A delivery marked offline before the lockout is still accepted if the phone syncs within this time after it.
              </Text>
            </div>
            <div>
              <NumberInput label="Low balance warning (days)" min={0} max={14} value={form.lowDays} onChange={set('lowDays')} />
              <Text size="sm" c="dimmed" mt={6}>Customers are warned when their wallet covers fewer delivery days than this.</Text>
            </div>
          </SimpleGrid>
          <Group justify="flex-end">
            <Button type="submit" loading={save.isPending}>Save settings</Button>
          </Group>
          {notes ? (
            <Alert color="leaf" variant="light" title="Saved">
              {notes.length ? <List size="sm">{notes.map((n) => <List.Item key={n}>{n}</List.Item>)}</List> : 'Nothing else changed.'}
            </Alert>
          ) : null}
        </Stack>
      </div>
    </>
  );
}
