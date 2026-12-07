// A horizontal strip of upcoming days, starting from the first day that can still change.
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { T } from './ui';
import { addDaysTo, parseDate } from '../lib/format';
import { colors, radius, space } from '../theme';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function DayPicker({ from, count = 14, value, onChange }) {
  const days = Array.from({ length: count }, (_, i) => addDaysTo(from, i));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }}>
      {days.map((d) => {
        const date = parseDate(d);
        const on = d === value;
        return (
          <Pressable
            key={d}
            onPress={() => onChange(d)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${DAY[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH[date.getUTCMonth()]}`}
            style={[styles.day, on && styles.on]}
          >
            <T variant="tiny" color={on ? colors.onInkMuted : colors.slate}>{DAY[date.getUTCDay()]}</T>
            <T variant="heading" color={on ? colors.onInk : colors.text}>{date.getUTCDate()}</T>
            <T variant="tiny" color={on ? colors.onInkMuted : colors.slate}>{MONTH[date.getUTCMonth()]}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  day: { width: 60, paddingVertical: space.sm, alignItems: 'center', borderRadius: radius.control, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
});
