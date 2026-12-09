// The demand sheet: what to procure and pack for a delivery date, per route.
// Live until the cutoff (a customer's skip changes it straight away), then locked and final.
import { useState } from 'react';
import { Button, Group, SegmentedControl, Table, Text } from '@mantine/core';
import { IconDownload, IconLock, IconPointFilled } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { api, download } from '../lib/api';
import { CATEGORY, countdown, dayLabel, istTime } from '../lib/format';
import { fail } from '../lib/notify';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';
import { palette } from '../theme';

const SKIP_LABEL = { skip: 'skipped the day', vacation: 'on vacation', insufficient_balance: 'low wallet balance' };

export default function Demand() {
  const [which, setWhich] = useState('tomorrow');
  const status = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/admin/dashboard') }); // for today's date
  const date = which === 'today' ? status.data?.date : undefined; // the API defaults to tomorrow
  const demand = useQuery({
    queryKey: ['demand', which, date],
    queryFn: () => api(`/admin/demand${date ? `?date=${date}` : ''}`),
    enabled: which === 'tomorrow' || Boolean(date),
    refetchInterval: (q) => (q.state.data?.locked ? false : 10000), // live sheets refresh themselves
  });

  const d = demand.data;
  return (
    <>
      <PageHeader title="Demand sheet" subtitle="What to procure and pack, per route.">
        <SegmentedControl value={which} onChange={setWhich} data={[{ value: 'tomorrow', label: 'Tomorrow' }, { value: 'today', label: 'Today' }]} />
        <Button
          leftSection={<IconDownload size={18} />}
          variant="default"
          disabled={!d}
          onClick={() => download(`/admin/demand.csv?date=${d.date}`, `worli-demand-${d.date}.csv`).catch(fail)}
        >
          Download CSV
        </Button>
      </PageHeader>

      {demand.isPending ? <LoadingState /> : demand.isError ? <ErrorState error={demand.error} onRetry={demand.refetch} /> : (
        <div className={`panel ${d.locked ? 'sheet-locked' : 'sheet-live'}`} style={{ padding: 28 }}>
          <Group justify="space-between" align="flex-start" wrap="wrap" mb="lg">
            <div>
              <Text ff="heading" fw={700} fz={28} lh={1.1}>{dayLabel(d.date)}</Text>
              <Text c="dimmed" mt={4}>{d.stops} household{d.stops === 1 ? '' : 's'} to deliver</Text>
            </div>
            <SheetState demand={d} />
          </Group>

          {d.products.length === 0 ? <Text c="dimmed">Nothing ordered for this day.</Text> : (
            <div style={{ overflowX: 'auto' }}>
              <Table miw={560} highlightOnHover={false}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Product</Table.Th>
                    {d.routes.map((r) => <Table.Th key={r} ta="right">{r}</Table.Th>)}
                    <Table.Th ta="right">Total</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {d.products.map((p) => (
                    <Table.Tr key={p.product_id}>
                      <Table.Td>
                        <Text fw={600}>{p.name} <Text span c="dimmed" fw={400}>{p.unit_label}</Text></Text>
                        <Text size="xs" c="dimmed">{CATEGORY[p.category]}, {p.customers} customer{p.customers === 1 ? '' : 's'}</Text>
                      </Table.Td>
                      {d.routes.map((r) => <Table.Td key={r} ta="right" className="num" fz="lg" c={p.by_route[r] ? undefined : 'dimmed'}>{p.by_route[r] || '–'}</Table.Td>)}
                      <Table.Td ta="right" className="num" fz={26} fw={700}>{p.quantity}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>
          )}

          {Object.keys(d.skipped).length ? (
            <Text size="sm" c="dimmed" mt="lg">
              Not on the sheet: {Object.entries(d.skipped).map(([reason, n]) => `${n} ${SKIP_LABEL[reason] || reason}`).join(', ')}.
            </Text>
          ) : null}
        </div>
      )}
    </>
  );
}

function SheetState({ demand: d }) {
  if (d.locked) {
    return (
      <Group gap={8} c={palette.ink}>
        <IconLock size={22} />
        <div>
          <Text fw={700}>Locked at {istTime(d.cutoff_at)}</Text>
          <Text size="sm" c="dimmed">Final. Customer changes now apply to the next day.</Text>
        </div>
      </Group>
    );
  }
  const left = Date.parse(d.cutoff_at) - Date.parse(d.server_now);
  return (
    <Group gap={8} c="marigold.8">
      <IconPointFilled size={22} />
      <div>
        <Text fw={700}>Live until {istTime(d.cutoff_at)}{left > 0 ? `, ${countdown(left)} left` : ''}</Text>
        <Text size="sm" c="dimmed">Customers can still skip or change. Updates every 10 seconds.</Text>
      </div>
    </Group>
  );
}
