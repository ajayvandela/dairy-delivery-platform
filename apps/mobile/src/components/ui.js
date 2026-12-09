// Shared building blocks. Kept deliberately small: text, buttons, fields, banners, states.
import { useState } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { colors, radius, space, type } from '../theme';

export function T({ variant = 'body', color = colors.text, style, ...props }) {
  return <Text style={[type[variant], { color }, style]} {...props} />;
}

// A scrolling screen with pull-to-refresh. `edges` controls safe-area padding.
// It is keyboard-aware: when a field is focused, the screen scrolls so the field
// (plus bottomOffset of breathing room) stays above the keyboard.
export function Screen({ children, onRefresh, refreshing = false, edges = ['top'], contentStyle, background = colors.milk }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: background }} edges={edges}>
      <KeyboardAwareScrollView
        bottomOffset={space.xl}
        contentContainerStyle={[{ padding: space.lg, paddingBottom: space.xxl * 2 }, contentStyle]}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.ink} /> : undefined}
      >
        {children}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const BUTTON = {
  primary: { bg: colors.ink, fg: colors.onInk, border: colors.ink },
  accent: { bg: colors.marigold, fg: colors.ink, border: colors.marigold },
  outline: { bg: 'transparent', fg: colors.ink, border: colors.line },
  onInk: { bg: 'rgba(243,246,250,0.12)', fg: colors.onInk, border: 'rgba(243,246,250,0.25)' },
  danger: { bg: 'transparent', fg: colors.chilli, border: colors.chilliSoft },
};

export function Button({ title, onPress, variant = 'primary', loading = false, disabled = false, style, small = false, accessibilityHint }) {
  const v = BUTTON[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: v.bg, borderColor: v.border, opacity: inactive ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={v.fg} /> : <T variant={small ? 'small' : 'subheading'} color={v.fg} style={{ fontWeight: '600' }}>{title}</T>}
    </Pressable>
  );
}

export function Field({ label, error, hint, style, ...input }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ marginBottom: space.lg }, style]}>
      <T variant="small" color={colors.slate} style={{ marginBottom: space.xs }}>{label}</T>
      <TextInput
        placeholderTextColor="#98A4B5"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.input, focused && { borderColor: colors.ink }, error && { borderColor: colors.chilli }]}
        accessibilityLabel={label}
        {...input}
      />
      {error ? <T variant="tiny" color={colors.chilli} style={{ marginTop: space.xs }}>{error}</T> : null}
      {!error && hint ? <T variant="tiny" color={colors.slate} style={{ marginTop: space.xs }}>{hint}</T> : null}
    </View>
  );
}

const BANNER = {
  warning: { bg: colors.marigoldSoft, fg: '#7A4E06' },
  info: { bg: '#E6EDF7', fg: colors.ink },
  success: { bg: colors.leafSoft, fg: '#1D5E3B' },
  error: { bg: colors.chilliSoft, fg: '#8E2A22' },
};

export function Banner({ tone = 'info', title, children, action }) {
  const b = BANNER[tone];
  return (
    <View style={[styles.banner, { backgroundColor: b.bg }]} accessibilityRole="alert">
      {title ? <T variant="subheading" color={b.fg}>{title}</T> : null}
      {children ? <T variant="small" color={b.fg} style={{ marginTop: title ? 2 : 0 }}>{children}</T> : null}
      {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
    </View>
  );
}

// Section heading with an optional action on the right.
export function Section({ title, action, children, style }) {
  return (
    <View style={[{ marginTop: space.xl }, style]}>
      <View style={styles.sectionHead}>
        <T variant="heading">{title}</T>
        {action}
      </View>
      {children}
    </View>
  );
}

export function LinkText({ title, onPress, color = colors.ink }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={10}>
      <T variant="small" color={color} style={{ fontWeight: '600', textDecorationLine: 'underline' }}>{title}</T>
    </Pressable>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.ink} />
      <T variant="small" color={colors.slate} style={{ marginTop: space.md }}>{label}</T>
    </View>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <View style={styles.center}>
      <T variant="heading" style={{ textAlign: 'center' }}>Couldn't load this</T>
      <T color={colors.slate} style={{ textAlign: 'center', marginTop: space.sm, marginBottom: space.lg }}>
        {error?.message || 'Something went wrong.'}
      </T>
      {onRetry ? <Button title="Try again" onPress={onRetry} style={{ alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

// Choice chips for a small set of options (single or multi select).
export function Chips({ options, value, onChange, multi = false }) {
  const selected = (v) => (multi ? value.includes(v) : value === v);
  const toggle = (v) => {
    if (!multi) return onChange(v);
    return onChange(selected(v) ? value.filter((x) => x !== v) : [...value, v].sort());
  };
  return (
    <View style={styles.chips}>
      {options.map((o) => (
        <Pressable
          key={String(o.value)}
          onPress={() => toggle(o.value)}
          accessibilityRole={multi ? 'checkbox' : 'radio'}
          accessibilityState={{ checked: selected(o.value) }}
          accessibilityLabel={o.a11y || o.label}
          style={[styles.chip, selected(o.value) && styles.chipOn]}
        >
          <T variant="small" color={selected(o.value) ? colors.onInk : colors.ink} style={{ fontWeight: '600' }}>{o.label}</T>
        </Pressable>
      ))}
    </View>
  );
}

export function Stepper({ value, onChange, min = 1, max = 10, label = 'Quantity' }) {
  return (
    <View style={styles.stepper} accessibilityLabel={`${label}: ${value}`}>
      <Pressable onPress={() => onChange(Math.max(min, value - 1))} disabled={value <= min} accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} style={styles.stepBtn}>
        <T variant="heading" color={value <= min ? colors.line : colors.ink}>−</T>
      </Pressable>
      <T variant="title" style={{ minWidth: 48, textAlign: 'center' }}>{value}</T>
      <Pressable onPress={() => onChange(Math.min(max, value + 1))} disabled={value >= max} accessibilityRole="button" accessibilityLabel={`Increase ${label}`} style={styles.stepBtn}>
        <T variant="heading" color={value >= max ? colors.line : colors.ink}>+</T>
      </Pressable>
    </View>
  );
}

export const Divider = () => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: space.md }} />;

const styles = StyleSheet.create({
  button: { minHeight: 52, borderRadius: radius.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  buttonSmall: { minHeight: 40, paddingHorizontal: space.md },
  input: { minHeight: 52, borderWidth: 1, borderColor: colors.line, borderRadius: radius.control, backgroundColor: colors.surface, paddingHorizontal: space.md, fontSize: 16, color: colors.text },
  banner: { borderRadius: radius.control, padding: space.md, marginTop: space.lg },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, minHeight: 320 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.line, borderRadius: radius.control, backgroundColor: colors.surface },
  stepBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});
