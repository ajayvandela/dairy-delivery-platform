// A list of products to pick one from.
import { Pressable, StyleSheet, View } from 'react-native';
import { Bottle } from './Bottle';
import { T } from './ui';
import { rupees } from '../lib/format';
import { colors, radius, space } from '../theme';

export function ProductPicker({ products, value, onChange, exclude = [] }) {
  return (
    <View style={{ gap: space.sm }}>
      {products.filter((p) => !exclude.includes(p.id)).map((p) => {
        const on = value === p.id;
        return (
          <Pressable
            key={p.id}
            onPress={() => onChange(p.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${p.name} ${p.unit_label}, ${rupees(p.price_paise)}`}
            style={[styles.row, on && styles.on]}
          >
            <View style={styles.glyph}><Bottle category={p.category} size={36} outline={on ? 'rgba(243,246,250,0.6)' : colors.line} /></View>
            <View style={{ flex: 1 }}>
              <T variant="subheading" color={on ? colors.onInk : colors.text}>{p.name}</T>
              <T variant="small" color={on ? colors.onInkMuted : colors.slate}>{p.unit_label}{p.is_returnable_bottle ? ', returnable glass bottle' : ''}</T>
            </View>
            <T variant="subheading" color={on ? colors.onInk : colors.text}>{rupees(p.price_paise)}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, minHeight: 64 },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  glyph: { width: 40, alignItems: 'center' },
});
