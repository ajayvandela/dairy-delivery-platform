import { useRouter } from 'expo-router';
import { useAuth } from '../lib/auth';
import { AddressForm } from '../components/AddressForm';
import { Screen, T } from '../components/ui';
import { colors, space } from '../theme';

export default function Onboarding() {
  const router = useRouter();
  const { user, finishOnboarding } = useAuth();

  return (
    <Screen edges={['top', 'bottom']}>
      <T variant="title" style={{ marginTop: space.xl }}>Where should we deliver?</T>
      <T color={colors.slate} style={{ marginTop: space.sm, marginBottom: space.xl }}>
        Your rider uses this before sunrise, so a landmark and clear instructions help.
      </T>
      <AddressForm
        askName
        initial={{ name: user?.name }}
        submitLabel="Save and continue"
        onSaved={async (profile) => {
          await finishOnboarding(profile.name);
          router.replace('/home');
        }}
      />
    </Screen>
  );
}
