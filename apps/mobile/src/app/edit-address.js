// Edit address and delivery instructions (same form as onboarding).
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useProfile } from '../lib/queries';
import { AddressForm } from '../components/AddressForm';
import { ErrorState, Loading, Screen } from '../components/ui';

export default function EditAddress() {
  const router = useRouter();
  const qc = useQueryClient();
  const profile = useProfile();

  if (profile.isPending) return <Screen edges={['bottom']}><Loading /></Screen>;
  if (profile.isError) return <Screen edges={['bottom']}><ErrorState error={profile.error} onRetry={profile.refetch} /></Screen>;

  return (
    <Screen edges={['bottom']}>
      <AddressForm
        askName
        initial={profile.data}
        submitLabel="Save changes"
        onSaved={async () => {
          await Promise.all(['profile', 'home'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
          router.back();
        }}
      />
    </Screen>
  );
}
