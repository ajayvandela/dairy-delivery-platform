// Account: who you are, where we deliver, bottles to return, sign out.
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useProfile } from '../../lib/queries';
import { instructionLabel } from '../../lib/format';
import { Button, Divider, ErrorState, Loading, Screen, Section, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';

export default function Account() {
  const router = useRouter();
  const qc = useQueryClient();
  const profile = useProfile();

  if (profile.isPending) return <Screen><Loading /></Screen>;
  if (profile.isError) return <Screen><ErrorState error={profile.error} onRetry={profile.refetch} /></Screen>;
  const p = profile.data;

  function signOut() {
    Alert.alert('Sign out?', 'Your plan keeps running. Sign in again with your phone number.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await useAuth.getState().signOut();
          qc.clear(); // don't show this customer's data to the next person who signs in
          router.replace('/login');
        },
      },
    ]);
  }

  const address = [p.address_line, p.landmark, p.area, p.city, p.pincode].filter(Boolean).join(', ');

  return (
    <Screen onRefresh={profile.refetch} refreshing={profile.isRefetching}>
      <T variant="title" style={{ marginTop: space.sm }}>{p.name}</T>
      <T color={colors.slate}>+91 {p.phone}</T>

      <Section title="Delivery">
        <View style={styles.card}>
          <T variant="small" color={colors.slate}>Address</T>
          <T style={{ marginTop: 2 }}>{address}</T>
          <Divider />
          <T variant="small" color={colors.slate}>When the rider arrives</T>
          <T style={{ marginTop: 2 }}>{instructionLabel(p.delivery_instruction)}</T>
          {p.delivery_note ? <T variant="small" color={colors.slate} style={{ marginTop: 2 }}>"{p.delivery_note}"</T> : null}
          <Button title="Edit address and instructions" variant="outline" small onPress={() => router.push('/edit-address')} style={{ marginTop: space.lg }} />
        </View>
      </Section>

      <Section title="Glass bottles">
        <T color={colors.slate}>
          {p.empty_bottles_due > 0
            ? `${p.empty_bottles_due} empty bottle${p.empty_bottles_due === 1 ? '' : 's'} to return. Leave them out and your rider will collect them.`
            : 'No bottles to return.'}
        </T>
      </Section>

      <Section title="More">
        <View style={styles.card}>
          <Row icon="notifications-outline" label="Notifications" onPress={() => router.push('/notifications')} />
          <Divider />
          <Row icon="document-text-outline" label="Monthly statement" onPress={() => router.push('/statement')} />
        </View>
      </Section>

      <Button title="Sign out" variant="danger" onPress={signOut} style={{ marginTop: space.xxl }} />
    </Screen>
  );
}

function Row({ icon, label, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.row}>
      <Ionicons name={icon} size={22} color={colors.ink} />
      <T style={{ flex: 1 }}>{label}</T>
      <Ionicons name="chevron-forward" size={18} color={colors.slate} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
});
