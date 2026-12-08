// A small drawn container for each product: a glass milk bottle, a curd pot, a paneer
// block, a ghee jar or a butter pat. Used in tomorrow's order so a household can see
// what arrives at a glance.
import { View } from 'react-native';

const FILL = {
  milk: '#FFFFFF',
  curd: '#FFF6E0',
  paneer: '#FFFDF6',
  ghee: '#F2C14E',
  butter: '#FBE7A1',
  other: '#E6EDF7',
};

export function Bottle({ category = 'milk', size = 28, outline = 'rgba(243,246,250,0.55)' }) {
  const fill = FILL[category] || FILL.other;
  const w = size * 0.5;
  const h = size;

  if (category === 'milk') {
    return (
      <View style={{ width: w, height: h, alignItems: 'center' }} accessibilityElementsHidden importantForAccessibility="no">
        <View style={{ width: w * 0.42, height: h * 0.12, backgroundColor: '#F2A93B', borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
        <View style={{ width: w * 0.42, height: h * 0.16, backgroundColor: fill, borderLeftWidth: 1, borderRightWidth: 1, borderColor: outline }} />
        <View style={{ width: w, height: h * 0.72, backgroundColor: fill, borderRadius: w * 0.28, borderWidth: 1, borderColor: outline }} />
      </View>
    );
  }
  if (category === 'curd' || category === 'ghee') {
    return (
      <View style={{ width: size * 0.7, height: h, justifyContent: 'flex-end', alignItems: 'center' }} accessibilityElementsHidden importantForAccessibility="no">
        <View style={{ width: size * 0.7, height: h * 0.14, backgroundColor: category === 'ghee' ? '#B7791F' : '#5B6B82', borderRadius: 2 }} />
        <View style={{ width: size * 0.62, height: h * 0.52, backgroundColor: fill, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, borderWidth: 1, borderColor: outline }} />
      </View>
    );
  }
  // paneer, butter, other: a wrapped block
  return (
    <View style={{ width: size * 0.75, height: h, justifyContent: 'flex-end' }} accessibilityElementsHidden importantForAccessibility="no">
      <View style={{ width: size * 0.75, height: h * 0.45, backgroundColor: fill, borderRadius: 4, borderWidth: 1, borderColor: outline }} />
    </View>
  );
}

// A row of glyphs for a quantity: 2 x Cow Milk -> two bottles (capped so it stays tidy).
export function BottleRow({ category, quantity, size }) {
  const shown = Math.min(quantity, 4);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, minWidth: 54 }}>
      {Array.from({ length: shown }, (_, i) => <Bottle key={i} category={category} size={size} />)}
    </View>
  );
}
