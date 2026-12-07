// Placeholder until the rider app (Phase 3).
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '../lib/auth';
import { Button, Screen, T } from '../components/ui';
import { colors, space } from '../theme';

export default function Rider() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, signOut } = useAuth();
  return (
    <Screen edges={['top', 'bottom']}>
      <T variant="title" style={{ marginTop: space.xxl }}>Hi {user?.name}</T>
      <T color={colors.slate} style={{ marginTop: space.sm, marginBottom: space.xl }}>
        The rider route screen is coming in the next build.
      </T>
      <Button title="Sign out" variant="outline" onPress={async () => { await signOut(); qc.clear(); router.replace('/login'); }} />
    </Screen>
  );
}
