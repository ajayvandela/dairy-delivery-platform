// Offers: create, edit, schedule (start and end), switch off, and see how much each one gave.
// The server checks every rule (dates, eligibility, limits) on each use; this page only edits them.
import { useState } from 'react';
import { Badge, Button, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput, Textarea } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { CATEGORY, istDateTime, rupees, toPaise } from '../lib/format';
import { fail, ok } from '../lib/notify';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';

const STATUS = { live: ['Live', 'leaf'], scheduled: ['Scheduled', 'marigold'], ended: ['Ended', 'gray'], off: ['Off', 'gray'] };
const ELIGIBILITY = { all: 'Everyone', new_customers: 'New customers', existing_customers: 'Existing customers' };
const TYPE = { intro_price: 'Intro price', recharge_bonus: 'Recharge bonus' };

function valueText(o) {
  if (o.type === 'intro_price') return `${CATEGORY[o.intro_category] || 'Items'} at ${rupees(o.intro_unit_price_paise)} each for the first ${o.intro_days} delivery days`;
  return `${rupees(o.bonus_paise)} bonus on a recharge of ${rupees(o.min_recharge_paise)} or more`;
}

export default function Offers() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['offers'], queryFn: () => api('/admin/offers') });
  const [editing, setEditing] = useState(null);
  const toggle = useMutation({
    mutationFn: (o) => api(`/admin/offers/${o.id}`, { method: 'PATCH', body: { is_active: !o.is_active } }),
    onSuccess: (o) => { qc.invalidateQueries({ queryKey: ['offers'] }); ok(o.is_active ? `${o.name} switched on.` : `${o.name} switched off. No new customer can use it.`); },
    onError: (e) => fail(e),
  });

  return (
    <>
      <PageHeader title="Offers" subtitle="Usage counts what customers actually received: delivered ₹1 days and bonus credit paid.">
        <Button leftSection={<IconPlus size={18} />} onClick={() => setEditing('new')}>New offer</Button>
      </PageHeader>
      {list.isPending ? <LoadingState /> : list.isError ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <Table miw={960}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Offer</Table.Th>
                <Table.Th>Who and how often</Table.Th>
                <Table.Th>When</Table.Th>
                <Table.Th ta="right">Customers</Table.Th>
                <Table.Th ta="right">Given</Table.Th>
                <Table.Th>On</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.data.offers.map((o) => (
                <Table.Tr key={o.id}>
                  <Table.Td maw={320}>
                    <Group gap={6}><Text fw={600}>{o.name}</Text><Badge color={STATUS[o.status][1]} variant="light">{STATUS[o.status][0]}</Badge></Group>
                    <Text size="sm" c="dimmed">{TYPE[o.type] || o.type}: {valueText(o)}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{ELIGIBILITY[o.eligibility]}</Text>
                    <Text size="sm" c="dimmed">{o.per_customer_limit}× per customer{o.total_usage_limit ? `, ${o.total_usage_limit} in total` : ''}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">From {istDateTime(o.starts_at)}</Text>
                    <Text size="sm" c="dimmed">{o.ends_at ? `Until ${istDateTime(o.ends_at)}` : 'No end date'}</Text>
                  </Table.Td>
                  <Table.Td ta="right" className="num" fz="lg">{o.customers_used}</Table.Td>
                  <Table.Td ta="right" className="num" fz="lg">{rupees(o.discount_given_paise)}</Table.Td>
                  <Table.Td><Switch checked={o.is_active} onChange={() => toggle.mutate(o)} color="leaf" aria-label={`${o.name} switched on`} /></Table.Td>
                  <Table.Td ta="right"><Button variant="subtle" size="xs" onClick={() => setEditing(o)}>Edit</Button></Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </div>
      )}
      {editing ? <OfferForm offer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

// <input type="datetime-local"> works in the browser's local time; the API stores instants.
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

function OfferForm({ offer, onClose }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    type: offer?.type ?? 'recharge_bonus',
    name: offer?.name ?? '',
    description: offer?.description ?? '',
    code: offer?.code ?? '',
    eligibility: offer?.eligibility ?? 'all',
    per_customer_limit: offer?.per_customer_limit ?? 1,
    total_usage_limit: offer?.total_usage_limit ?? '',
    starts_at: toLocalInput(offer?.starts_at ?? new Date().toISOString()),
    ends_at: toLocalInput(offer?.ends_at),
    intro_days: offer?.intro_days ?? 7,
    intro_price: offer ? (offer.intro_unit_price_paise ?? 100) / 100 : 1,
    intro_category: offer?.intro_category ?? 'milk',
    min_recharge: offer ? Number(offer.min_recharge_paise ?? 0) / 100 : 2000,
    bonus: offer ? Number(offer.bonus_paise ?? 0) / 100 : 100,
  });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.currentTarget ? v.currentTarget.value : v }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        description: f.description || null,
        code: f.code || null,
        eligibility: f.eligibility,
        per_customer_limit: Number(f.per_customer_limit),
        total_usage_limit: f.total_usage_limit === '' ? null : Number(f.total_usage_limit),
        starts_at: fromLocalInput(f.starts_at),
        ends_at: fromLocalInput(f.ends_at),
        ...(f.type === 'intro_price'
          ? { intro_days: Number(f.intro_days), intro_unit_price_paise: toPaise(f.intro_price), intro_category: f.intro_category }
          : { min_recharge_paise: toPaise(f.min_recharge), bonus_paise: toPaise(f.bonus) }),
      };
      return offer
        ? api(`/admin/offers/${offer.id}`, { method: 'PATCH', body })
        : api('/admin/offers', { method: 'POST', body: { type: f.type, ...body } });
    },
    onSuccess: (o) => { qc.invalidateQueries({ queryKey: ['offers'] }); ok(`${o.name} saved (${STATUS[o.status][0].toLowerCase()}).`); onClose(); },
    onError: (e) => fail(e),
  });

  return (
    <Modal opened onClose={onClose} size="lg" title={<Text ff="heading" fw={700} fz="xl">{offer ? `Edit ${offer.name}` : 'New offer'}</Text>}>
      <Stack component="form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {!offer ? (
          <Select label="Type" value={f.type} onChange={set('type')} allowDeselect={false} data={Object.entries(TYPE).map(([value, label]) => ({ value, label }))} />
        ) : <Text size="sm" c="dimmed">Type: {TYPE[offer.type]} (can't be changed)</Text>}
        <TextInput label="Name customers see" required value={f.name} onChange={set('name')} placeholder={f.type === 'intro_price' ? 'First week at ₹1' : '₹100 bonus on ₹2,000'} />
        <Textarea label="Description" autosize minRows={2} value={f.description} onChange={set('description')} />

        {f.type === 'intro_price' ? (
          <SimpleGrid cols={3}>
            <Select label="Applies to" value={f.intro_category} onChange={set('intro_category')} allowDeselect={false} data={Object.entries(CATEGORY).map(([value, label]) => ({ value, label }))} />
            <NumberInput label="Price per item (₹)" min={0} decimalScale={2} required value={f.intro_price} onChange={set('intro_price')} />
            <NumberInput label="For how many delivery days" min={1} max={60} required value={f.intro_days} onChange={set('intro_days')} />
          </SimpleGrid>
        ) : (
          <SimpleGrid cols={2}>
            <NumberInput label="Minimum recharge (₹)" min={1} required value={f.min_recharge} onChange={set('min_recharge')} thousandSeparator="," />
            <NumberInput label="Bonus credit (₹)" min={1} required value={f.bonus} onChange={set('bonus')} />
          </SimpleGrid>
        )}

        <SimpleGrid cols={3}>
          <Select label="Who can use it" value={f.eligibility} onChange={set('eligibility')} allowDeselect={false} data={Object.entries(ELIGIBILITY).map(([value, label]) => ({ value, label }))} />
          <NumberInput label="Uses per customer" min={1} max={100} required value={f.per_customer_limit} onChange={set('per_customer_limit')} />
          <NumberInput label="Total uses (optional)" min={1} value={f.total_usage_limit} onChange={set('total_usage_limit')} placeholder="No limit" />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <TextInput type="datetime-local" label="Starts" required value={f.starts_at} onChange={set('starts_at')} description="A future date schedules it." />
          <TextInput type="datetime-local" label="Ends (optional)" value={f.ends_at} onChange={set('ends_at')} description="Leave empty to run until switched off." />
        </SimpleGrid>
        <TextInput label="Code (optional)" value={f.code} onChange={set('code')} placeholder="WELCOME" />

        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{offer ? 'Save offer' : 'Create offer'}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
