// One wallet ledger line (used by the wallet and the monthly statement).
import { StyleSheet, View } from 'react-native';
import { istDateTime, rupees } from '../lib/format';
import { T } from './ui';
import { colors, space } from '../theme';

export function EntryRow({ entry: e }) {
  const credit = e.amount_paise > 0;
  return (
    <View style={styles.row} accessibilityLabel={`${e.label}, ${credit ? 'credit' : 'debit'} ${rupees(Math.abs(e.amount_paise))}`}>
      <View style={{ flex: 1, paddingRight: space.md }}>
        <T variant="subheading">{e.label}</T>
        <T variant="small" color={colors.slate}>{e.description || e.reason || e.offer_name || ''}</T>
        {e.saved_paise > 0 ? <T variant="tiny" color={colors.leaf}>Saved {rupees(e.saved_paise)} with an offer</T> : null}
        <T variant="tiny" color={colors.slate} style={{ marginTop: 2 }}>{istDateTime(e.created_at)}</T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T variant="subheading" color={credit ? colors.leaf : colors.text}>{rupees(e.amount_paise, { sign: true })}</T>
        <T variant="tiny" color={colors.slate}>Balance {rupees(e.balance_after_paise)}</T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space.xs },
});
