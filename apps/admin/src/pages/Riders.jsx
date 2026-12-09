// Riders and routes: add riders, give each route a rider, and set which customers are on a
// route and in what order. Reassigning moves today's open stops too (a stand-in rider sees
// them at once).
import { useEffect, useState } from 'react';
import { ActionIcon, Badge, Button, Group, Modal, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconPlus, IconX } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fail, ok } from '../lib/notify';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';

export default function Riders() {
  const riders = useQuery({ queryKey: ['riders'], queryFn: () => api('/admin/riders') });
  const routes = useQuery({ queryKey: ['routes'], queryFn: () => api('/admin/routes') });
  const [addingRider, setAddingRider] = useState(false);
  const [addingRoute, setAddingRoute] = useState(false);

  if (riders.isPending || routes.isPending) return <LoadingState />;
  if (riders.isError) return <ErrorState error={riders.error} onRetry={riders.refetch} />;
  if (routes.isError) return <ErrorState error={routes.error} onRetry={routes.refetch} />;

  const allCustomers = [
    ...routes.data.routes.flatMap((r) => r.customers.map((c) => ({ ...c, route_name: r.name }))),
    ...routes.data.unassigned,
  ];

  return (
    <>
      <PageHeader title="Riders & routes" subtitle="Riders sign in to the app with their phone number.">
        <Button variant="default" leftSection={<IconPlus size={18} />} onClick={() => setAddingRoute(true)}>New route</Button>
        <Button leftSection={<IconPlus size={18} />} onClick={() => setAddingRider(true)}>Add rider</Button>
      </PageHeader>

      <RiderTable riders={riders.data.riders} />

      <Text component="h2" ff="heading" fw={600} fz={20} mt={36} mb="sm">Routes</Text>
      {routes.data.unassigned.length ? (
        <Text c="chilli" mb="sm">{routes.data.unassigned.length} customer{routes.data.unassigned.length === 1 ? ' is' : 's are'} on no route and won't get deliveries: {routes.data.unassigned.map((c) => c.name).join(', ')}.</Text>
      ) : null}
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        {routes.data.routes.map((r) => (
          <RouteEditor key={r.id} route={r} riders={riders.data.riders} customers={allCustomers} />
        ))}
      </SimpleGrid>

      {addingRider ? <AddRider onClose={() => setAddingRider(false)} /> : null}
      {addingRoute ? <AddRoute riders={riders.data.riders} onClose={() => setAddingRoute(false)} /> : null}
    </>
  );
}

function RiderTable({ riders }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: (r) => api(`/admin/riders/${r.id}`, { method: 'PATCH', body: { is_active: !r.is_active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['riders'] }),
    onError: (e) => fail(e),
  });
  return (
    <div className="panel" style={{ overflowX: 'auto' }}>
      <Table miw={560}>
        <Table.Thead>
          <Table.Tr><Table.Th>Rider</Table.Th><Table.Th>Phone</Table.Th><Table.Th>Routes</Table.Th><Table.Th>Can sign in</Table.Th></Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {riders.map((r) => (
            <Table.Tr key={r.id}>
              <Table.Td fw={600}>{r.name}</Table.Td>
              <Table.Td>+91 {r.phone}</Table.Td>
              <Table.Td>{r.routes.length ? r.routes.map((x) => x.name).join(', ') : <Text c="dimmed" size="sm">No route</Text>}</Table.Td>
              <Table.Td><Switch checked={r.is_active} onChange={() => toggle.mutate(r)} color="leaf" aria-label={`${r.name} can sign in`} /></Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}

function RouteEditor({ route, riders, customers }) {
  const qc = useQueryClient();
  const [order, setOrder] = useState(route.customers.map((c) => c.id));
  useEffect(() => setOrder(route.customers.map((c) => c.id)), [route.customers]);
  const byId = Object.fromEntries(customers.map((c) => [c.id, c]));
  const dirty = order.join() !== route.customers.map((c) => c.id).join();

  const refresh = () => Promise.all(['routes', 'riders', 'customers', 'dashboard'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const setRider = useMutation({
    mutationFn: (riderId) => api(`/admin/routes/${route.id}`, { method: 'PATCH', body: { rider_id: riderId } }),
    onSuccess: (r) => { refresh(); ok(r.moved_stops ? `${r.moved_stops} open stop${r.moved_stops === 1 ? '' : 's'} moved to the new rider.` : 'Rider updated.'); },
    onError: (e) => fail(e),
  });
  const saveStops = useMutation({
    mutationFn: () => api(`/admin/routes/${route.id}/stops`, { method: 'PUT', body: { customer_ids: order } }),
    onSuccess: () => { refresh(); ok(`${route.name} saved.`); },
    onError: (e) => fail(e),
  });

  const move = (i, delta) => setOrder((o) => {
    const next = [...o];
    [next[i], next[i + delta]] = [next[i + delta], next[i]];
    return next;
  });
  const candidates = customers.filter((c) => !order.includes(c.id))
    .map((c) => ({ value: c.id, label: `${c.name} (${c.area || 'no area'})${c.route_name ? `, now on ${c.route_name}` : ''}` }));

  return (
    <div className="panel" style={{ padding: 20 }}>
      <Group justify="space-between" mb="md" wrap="nowrap">
        <div>
          <Text ff="heading" fw={700} fz="lg">{route.name}</Text>
          <Text size="sm" c="dimmed">{route.hub_name}, {order.length} stop{order.length === 1 ? '' : 's'}</Text>
        </div>
        <Select
          aria-label={`Rider for ${route.name}`}
          placeholder="No rider"
          value={route.rider_id}
          onChange={(v) => setRider.mutate(v)}
          data={riders.filter((r) => r.is_active || r.id === route.rider_id).map((r) => ({ value: r.id, label: r.name }))}
          w={170}
          clearable
        />
      </Group>
      <Stack gap={4}>
        {order.map((id, i) => (
          <Group key={id} gap="xs" wrap="nowrap" p={6} style={{ borderRadius: 8, background: '#F3F6FA' }}>
            <Badge variant="filled" color="ink" circle size="lg">{i + 1}</Badge>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text size="sm" fw={600} truncate>{byId[id]?.name}</Text>
              <Text size="xs" c="dimmed" truncate>{byId[id]?.address_line}, {byId[id]?.area}</Text>
            </div>
            <ActionIcon variant="subtle" color="ink" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><IconArrowUp size={16} /></ActionIcon>
            <ActionIcon variant="subtle" color="ink" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><IconArrowDown size={16} /></ActionIcon>
            <ActionIcon variant="subtle" color="chilli" onClick={() => setOrder((o) => o.filter((x) => x !== id))} aria-label={`Take ${byId[id]?.name} off the route`}><IconX size={16} /></ActionIcon>
          </Group>
        ))}
      </Stack>
      <Select
        mt="md"
        placeholder="Add a customer to this route"
        searchable
        data={candidates}
        value={null}
        onChange={(v) => v && setOrder((o) => [...o, v])}
        nothingFoundMessage="No other customers"
      />
      {dirty ? (
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={() => setOrder(route.customers.map((c) => c.id))}>Undo changes</Button>
          <Button onClick={() => saveStops.mutate()} loading={saveStops.isPending}>Save route</Button>
        </Group>
      ) : null}
    </div>
  );
}

function AddRider({ onClose }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const save = useMutation({
    mutationFn: () => api('/admin/riders', { method: 'POST', body: { name, phone } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['riders'] }); ok(`${r.name} can now sign in with +91 ${r.phone}.`); onClose(); },
    onError: (e) => fail(e),
  });
  return (
    <Modal opened onClose={onClose} title={<Text ff="heading" fw={700} fz="xl">Add a rider</Text>}>
      <Stack component="form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextInput label="Name" required value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <TextInput label="Mobile number" description="The rider signs in with this number." required value={phone} onChange={(e) => setPhone(e.currentTarget.value)} placeholder="98450 12345" />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Add rider</Button></Group>
      </Stack>
    </Modal>
  );
}

function AddRoute({ riders, onClose }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [riderId, setRiderId] = useState(null);
  const save = useMutation({
    mutationFn: () => api('/admin/routes', { method: 'POST', body: { name, rider_id: riderId } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['routes'] }); qc.invalidateQueries({ queryKey: ['riders'] }); ok(`${r.name} created. Add customers to it below.`); onClose(); },
    onError: (e) => fail(e),
  });
  return (
    <Modal opened onClose={onClose} title={<Text ff="heading" fw={700} fz="xl">New route</Text>}>
      <Stack component="form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextInput label="Route name" required value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder="HSR Layout Morning" />
        <Select label="Rider" placeholder="Choose later" clearable value={riderId} onChange={setRiderId} data={riders.filter((r) => r.is_active).map((r) => ({ value: r.id, label: r.name }))} />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Create route</Button></Group>
      </Stack>
    </Modal>
  );
}
