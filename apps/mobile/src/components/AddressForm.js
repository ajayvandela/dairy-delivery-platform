// Address and delivery instructions. Used in onboarding and when editing the profile.
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../lib/api';
import { INSTRUCTIONS } from '../lib/format';
import { Button, Chips, Field, T } from './ui';
import { colors, space } from '../theme';

const AREAS = ['Indiranagar', 'Koramangala', 'Domlur', 'HSR Layout', 'Other'];

export function AddressForm({ initial = {}, askName = false, submitLabel, onSaved }) {
  const [form, setForm] = useState({
    name: initial.name && initial.name !== 'New customer' ? initial.name : '',
    address_line: initial.address_line || '',
    landmark: initial.landmark || '',
    area: initial.area || 'Indiranagar',
    pincode: initial.pincode || '',
    delivery_instruction: initial.delivery_instruction || 'ring_bell',
    delivery_note: initial.delivery_note || '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  async function save() {
    const e = {};
    if (askName && form.name.trim().length < 2) e.name = 'Please enter your name.';
    if (form.address_line.trim().length < 5) e.address_line = 'Please enter your house number and street.';
    if (form.pincode && !/^\d{6}$/.test(form.pincode)) e.pincode = 'Pincode must be 6 digits.';
    if (form.delivery_instruction === 'other' && !form.delivery_note.trim()) e.delivery_note = 'Tell the rider what to do.';
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      const body = { ...form, name: askName ? form.name.trim() : undefined, pincode: form.pincode || null, landmark: form.landmark || null, delivery_note: form.delivery_note || null };
      const profile = await api('/me/profile', { method: 'PUT', body });
      await onSaved(profile);
    } catch (err) {
      setErrors({ form: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <View>
      {askName ? <Field label="Your name" value={form.name} onChangeText={set('name')} error={errors.name} autoCapitalize="words" /> : null}
      <Field label="House / flat number and street" value={form.address_line} onChangeText={set('address_line')} error={errors.address_line} placeholder="e.g. 42, 12th Main Road" />
      <Field label="Landmark (optional)" value={form.landmark} onChangeText={set('landmark')} placeholder="e.g. Opposite the park" />

      <T variant="small" color={colors.slate} style={{ marginBottom: space.sm }}>Area</T>
      <Chips options={AREAS.map((a) => ({ value: a, label: a }))} value={form.area} onChange={set('area')} />

      <Field label="Pincode" value={form.pincode} onChangeText={set('pincode')} error={errors.pincode} keyboardType="number-pad" maxLength={6} style={{ marginTop: space.lg }} />

      <T variant="small" color={colors.slate} style={{ marginBottom: space.sm }}>When the rider arrives</T>
      <Chips options={INSTRUCTIONS} value={form.delivery_instruction} onChange={set('delivery_instruction')} />
      <Field
        label="Note for the rider (optional)"
        value={form.delivery_note}
        onChangeText={set('delivery_note')}
        error={errors.delivery_note}
        placeholder="e.g. Don't ring before 6 AM, baby sleeping"
        style={{ marginTop: space.lg }}
      />

      {errors.form ? <T variant="small" color={colors.chilli} style={{ marginBottom: space.md }}>{errors.form}</T> : null}
      <Button title={submitLabel} onPress={save} loading={saving} />
    </View>
  );
}
