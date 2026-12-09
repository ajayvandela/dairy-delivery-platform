// Products: add, edit, set the price, switch on or off.
import { useState } from 'react';
import { Badge, Button, Checkbox, Group, Modal, NumberInput, Select, Stack, Switch, Table, Text, TextInput, Textarea } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { CATEGORY, rupees, toPaise } from '../lib/format';
import { fail, ok } from '../lib/notify';
import { PageHeader } from '../components/Shell';
import { ErrorState, LoadingState } from '../components/States';

export default function Products() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['products'], queryFn: () => api('/admin/products') });
  const [editing, setEditing] = useState(null); // null, 'new' or a product

  const toggle = useMutation({
    mutationFn: (p) => api(`/admin/products/${p.id}`, { method: 'PATCH', body: { is_active: !p.is_active } }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['products'] });
      ok(p.is_active ? `${p.name} is on sale again.` : `${p.name} is switched off. It leaves every order that isn't locked yet.`);
    },
    onError: (e) => fail(e),
  });

  return (
    <>
      <PageHeader title="Products" subtitle="Price changes apply to orders not yet locked. Locked days keep their price.">
        <Button leftSection={<IconPlus size={18} />} onClick={() => setEditing('new')}>Add product</Button>
      </PageHeader>
      {list.isPending ? <LoadingState /> : list.isError ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <Table miw={720}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Product</Table.Th>
                <Table.Th>Category</Table.Th>
                <Table.Th ta="right">Price</Table.Th>
                <Table.Th ta="right">Subscribers</Table.Th>
                <Table.Th>On sale</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.data.products.map((p) => (
                <Table.Tr key={p.id} style={{ opacity: p.is_active ? 1 : 0.6 }}>
                  <Table.Td>
                    <Text fw={600}>{p.name} <Text span c="dimmed" fw={400}>{p.unit_label}</Text></Text>
                    {p.is_returnable_bottle ? <Badge size="xs" variant="light" color="ink">Glass bottle</Badge> : null}
                  </Table.Td>
                  <Table.Td>{CATEGORY[p.category]}</Table.Td>
                  <Table.Td ta="right" className="num" fz="lg">{rupees(p.price_paise)}</Table.Td>
                  <Table.Td ta="right" className="num">{p.active_subscriptions}</Table.Td>
                  <Table.Td>
                    <Switch
                      checked={p.is_active}
                      onChange={() => toggle.mutate(p)}
                      color="leaf"
                      aria-label={`${p.name} on sale`}
                      label={!p.is_active && p.active_subscriptions ? `${p.active_subscriptions} paused` : null}
                    />
                  </Table.Td>
                  <Table.Td ta="right"><Button variant="subtle" size="xs" onClick={() => setEditing(p)}>Edit</Button></Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </div>
      )}
      {editing ? <ProductForm product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function ProductForm({ product, onClose }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: product?.name ?? '',
    unit_label: product?.unit_label ?? '',
    category: product?.category ?? 'milk',
    price: product ? product.price_paise / 100 : '',
    description: product?.description ?? '',
    is_returnable_bottle: product?.is_returnable_bottle ?? false,
  });
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.currentTarget ? v.currentTarget.value : v }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name, unit_label: form.unit_label, category: form.category, price_paise: toPaise(form.price),
        description: form.description || null, is_returnable_bottle: form.is_returnable_bottle,
      };
      return product
        ? api(`/admin/products/${product.id}`, { method: 'PATCH', body })
        : api('/admin/products', { method: 'POST', body });
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['products'] });
      ok(product ? `${p.name} saved.` : `${p.name} added.`);
      onClose();
    },
    onError: (e) => fail(e),
  });

  return (
    <Modal opened onClose={onClose} title={<Text ff="heading" fw={700} fz="xl">{product ? `Edit ${product.name}` : 'Add a product'}</Text>}>
      <Stack component="form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextInput label="Name" required value={form.name} onChange={set('name')} placeholder="Cow Milk" />
        <Group grow>
          <TextInput label="Unit" required value={form.unit_label} onChange={set('unit_label')} placeholder="500 ml" />
          <Select label="Category" value={form.category} onChange={set('category')} allowDeselect={false} data={Object.entries(CATEGORY).map(([value, label]) => ({ value, label }))} />
        </Group>
        <NumberInput label="Price (₹)" required min={1} decimalScale={2} value={form.price} onChange={set('price')} />
        <Textarea label="Description" autosize minRows={2} value={form.description} onChange={set('description')} />
        <Checkbox label="Comes in a returnable glass bottle" checked={form.is_returnable_bottle} onChange={(e) => set('is_returnable_bottle')(e.currentTarget.checked)} />
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{product ? 'Save' : 'Add product'}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
