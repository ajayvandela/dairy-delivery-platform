// Customers: subscriptions, wallet balance, and a manual credit or debit with a reason.
import { useMemo, useState } from 'react';
import { Alert, Badge, Button, Group, Modal, NumberInput, SegmentedControl, Stack, Table, Text, TextInput, Textarea } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconSearch } from '@tabler/icons-react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { rupees, toPaise } from '../lib/format';
import { fail, ok } from '../lib/notify';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';

export default function Customers() {
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 250);
  const list = useQuery({
    queryKey: ['customers', debounced],
    queryFn: () => api(`/admin/customers?search=${encodeURIComponent(debounced)}`),
    placeholderData: keepPreviousData,
  });
  const [adjusting, setAdjusting] = useState(null);

  return (
    <>
      <PageHeader title="Customers" subtitle={list.data ? `${list.data.customers.length} customers` : null}>
        <TextInput
          placeholder="Name, phone or area"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          aria-label="Search customers"
          w={260}
        />
      </PageHeader>
      {list.isPending ? <LoadingState /> : list.isError ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <Table miw={900}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Customer</Table.Th>
                <Table.Th>Route</Table.Th>
                <Table.Th>Subscriptions (from tomorrow)</Table.Th>
                <Table.Th ta="right">Wallet</Table.Th>
                <Table.Th ta="right">Streak</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.data.customers.map((c) => {
                const daily = c.subscriptions.reduce((n, s) => n + s.daily_value_paise, 0);
                return (
                  <Table.Tr key={c.id}>
                    <Table.Td>
                      <Text fw={600}>{c.name}</Text>
                      <Text size="sm" c="dimmed">+91 {c.phone}, {c.area || 'no area'}</Text>
                    </Table.Td>
                    <Table.Td>{c.route_name ? `${c.route_name} #${c.route_sequence}` : <Badge color="chilli" variant="light">No route</Badge>}</Table.Td>
                    <Table.Td>
                      {c.subscriptions.length === 0 ? <Text c="dimmed" size="sm">None</Text> : c.subscriptions.map((s) => (
                        <Text key={`${s.name}${s.unit_label}`} size="sm" td={s.product_active ? undefined : 'line-through'}>
                          {s.quantity} × {s.name} {s.unit_label}, <Text span c="dimmed">{s.frequency}</Text>
                        </Text>
                      ))}
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text className="num" fz="lg" c={daily && c.wallet_balance_paise < daily * 2 ? 'chilli' : undefined}>{rupees(c.wallet_balance_paise)}</Text>
                      {daily && c.wallet_balance_paise < daily * 2 ? <Text size="xs" c="chilli">Low</Text> : null}
                    </Table.Td>
                    <Table.Td ta="right" className="num">{c.current_streak}</Table.Td>
                    <Table.Td ta="right"><Button variant="subtle" size="xs" onClick={() => setAdjusting(c)}>Adjust wallet</Button></Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </div>
      )}
      {adjusting ? <WalletAdjust customer={adjusting} onClose={() => setAdjusting(null)} /> : null}
    </>
  );
}

function WalletAdjust({ customer, onClose }) {
  const qc = useQueryClient();
  const [direction, setDirection] = useState('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  // One key per form: a double click or a retried request is recorded only once by the server.
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);
  const paise = amount ? toPaise(amount) : 0;
  const after = customer.wallet_balance_paise + (direction === 'credit' ? paise : -paise);

  const save = useMutation({
    mutationFn: () => api(`/admin/customers/${customer.id}/wallet`, {
      method: 'POST', body: { direction, amount_paise: paise, reason, idempotency_key: idempotencyKey },
    }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      ok(`${customer.name}'s balance is now ${rupees(r.balance_paise)}.`, direction === 'credit' ? 'Credited' : 'Debited');
      onClose();
    },
    onError: (e) => fail(e),
  });

  return (
    <Modal opened onClose={onClose} title={<Text ff="heading" fw={700} fz="xl">Adjust {customer.name}'s wallet</Text>}>
      <Stack component="form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Text c="dimmed">Current balance <Text span className="num" fw={700} c="dark">{rupees(customer.wallet_balance_paise)}</Text></Text>
        <SegmentedControl value={direction} onChange={setDirection} data={[{ value: 'credit', label: 'Credit (add)' }, { value: 'debit', label: 'Debit (take)' }]} />
        <NumberInput label="Amount (₹)" required min={1} decimalScale={2} value={amount} onChange={setAmount} />
        <Textarea label="Reason" description="Shown to the customer and kept on their statement." required minLength={3} value={reason} onChange={(e) => setReason(e.currentTarget.value)} placeholder="e.g. Spoilt milk on 7 Dec" />
        {paise > 0 ? (
          after < 0
            ? <Alert color="chilli" variant="light">This would take the balance below zero.</Alert>
            : <Text>New balance: <Text span className="num" fw={700}>{rupees(after)}</Text></Text>
        ) : null}
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button type="submit" color={direction === 'credit' ? 'leaf' : 'chilli'} loading={save.isPending} disabled={!paise || after < 0 || reason.trim().length < 3}>
            {direction === 'credit' ? `Credit ${paise ? rupees(paise) : ''}` : `Debit ${paise ? rupees(paise) : ''}`}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
