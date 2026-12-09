// Today: the headline on-time rate, live progress per route (refreshed every 5 seconds while
// riders work), and the daily report of revenue and not-delivered rate.
import { Group, Progress, SimpleGrid, Table, Text, Tooltip } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { countdown, dayLabel, istTime, pct, rupees } from '../lib/format';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';
import { palette } from '../theme';

export default function Dashboard() {
  const status = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/admin/dashboard'), refetchInterval: 5000 });
  const report = useQuery({ queryKey: ['reports'], queryFn: () => api('/admin/reports?days=14'), refetchInterval: 60000 });

  if (status.isPending) return <LoadingState />;
  if (status.isError) return <ErrorState error={status.error} onRetry={status.refetch} />;
  const s = status.data;
  const left = Date.parse(s.lockout_at) - Date.parse(s.server_now);

  return (
    <>
      <PageHeader title={`Today, ${dayLabel(s.date)}`}>
        <Group gap={8}>
          <span className="pulse" aria-hidden />
          <Text size="sm" c="dimmed">Live, updated {istTime(s.server_now)}</Text>
        </Group>
      </PageHeader>

      <div className="panel" style={{ padding: 28 }}>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl">
          <div>
            <Text c="dimmed" size="sm">Delivered on time</Text>
            <Text className="num" fz={88} fw={700} lh={1} c={palette.ink}>{pct(s.on_time_rate)}</Text>
            <Text mt="xs">
              <b>{s.totals.delivered}</b> of {s.totals.due} stops delivered
              {s.totals.not_delivered ? <>, <Text span c="chilli" fw={600}>{s.totals.not_delivered} not delivered</Text></> : null}
              {s.totals.skipped ? <Text span c="dimmed">, {s.totals.skipped} skipped by customers</Text> : null}
            </Text>
          </div>
          <div>
            <Text c="dimmed" size="sm">Rider lockout</Text>
            <Text className="num" fz={40} fw={700} lh={1.1} c={left > 0 ? palette.marigold : palette.ink}>{istTime(s.lockout_at)}</Text>
            <Text mt="xs" c="dimmed">
              {left > 0
                ? `${countdown(left)} left. ${s.totals.pending} stop${s.totals.pending === 1 ? '' : 's'} still to deliver.`
                : 'Closed. Stops not marked by then were counted as missed, and not charged.'}
            </Text>
          </div>
        </SimpleGrid>
      </div>

      <Text component="h2" ff="heading" fw={600} fz={20} mt={36} mb="sm">Routes</Text>
      {s.routes.length === 0 ? <Text c="dimmed">No deliveries today.</Text> : (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <Table miw={720}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Route</Table.Th>
                <Table.Th w="34%">Progress</Table.Th>
                <Table.Th ta="right">Delivered</Table.Th>
                <Table.Th ta="right">Pending</Table.Th>
                <Table.Th ta="right">Not delivered</Table.Th>
                <Table.Th ta="right">Last drop</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {s.routes.map((r) => {
                const due = r.delivered + r.pending + r.not_delivered;
                const share = (n) => (due ? (n / due) * 100 : 0);
                return (
                  <Table.Tr key={r.route_id || 'none'}>
                    <Table.Td>
                      <Text fw={600}>{r.route}</Text>
                      <Text size="sm" c={r.rider ? 'dimmed' : 'chilli'}>{r.rider || 'No rider assigned'}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Progress.Root size={14} radius="xl" aria-label={`${r.delivered} of ${due} delivered`}>
                        <Tooltip label={`${r.delivered} delivered`}><Progress.Section value={share(r.delivered)} color="leaf" /></Tooltip>
                        <Tooltip label={`${r.not_delivered} not delivered`}><Progress.Section value={share(r.not_delivered)} color="chilli" /></Tooltip>
                      </Progress.Root>
                    </Table.Td>
                    <Table.Td ta="right" className="num" fz="lg" c="leaf.7">{r.delivered}</Table.Td>
                    <Table.Td ta="right" className="num" fz="lg">{r.pending}</Table.Td>
                    <Table.Td ta="right" className="num" fz="lg" c={r.not_delivered ? 'chilli' : undefined}>{r.not_delivered}</Table.Td>
                    <Table.Td ta="right" c="dimmed">{r.last_delivered_at ? istTime(r.last_delivered_at) : '–'}</Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </div>
      )}

      <Text component="h2" ff="heading" fw={600} fz={20} mt={36} mb="sm">Last 14 days</Text>
      {report.isPending ? <LoadingState /> : report.isError ? <ErrorState error={report.error} onRetry={report.refetch} /> : (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <Table miw={720}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Day</Table.Th>
                <Table.Th ta="right">Revenue</Table.Th>
                <Table.Th ta="right">Offer discounts</Table.Th>
                <Table.Th ta="right">Recharges</Table.Th>
                <Table.Th ta="right">Delivered</Table.Th>
                <Table.Th ta="right">Not delivered</Table.Th>
                <Table.Th w={150}>Not-delivered rate</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {report.data.days.map((d) => (
                <Table.Tr key={d.date}>
                  <Table.Td>{dayLabel(d.date)}{d.date === s.date ? <Text span c="dimmed" size="sm"> (today)</Text> : null}</Table.Td>
                  <Table.Td ta="right" className="num">{rupees(d.revenue_paise)}</Table.Td>
                  <Table.Td ta="right" className="num" c="dimmed">{d.discount_paise ? rupees(d.discount_paise) : '–'}</Table.Td>
                  <Table.Td ta="right" className="num">{d.recharges_paise ? rupees(d.recharges_paise) : '–'}</Table.Td>
                  <Table.Td ta="right" className="num">{d.delivered}</Table.Td>
                  <Table.Td ta="right" className="num">{d.not_delivered}</Table.Td>
                  <Table.Td>
                    <Group gap={8} wrap="nowrap">
                      <Progress value={(d.not_delivered_rate || 0) * 100} color="chilli" size={8} w={70} aria-hidden />
                      <Text size="sm" className="num">{pct(d.not_delivered_rate)}</Text>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </div>
      )}
    </>
  );
}
