// Entry: send each person to the right place for their role.
import { Redirect } from 'expo-router';
import { useAuth } from '../lib/auth';

export default function Index() {
  const { token, user, needsOnboarding } = useAuth();
  if (!token) return <Redirect href="/login" />;
  if (user?.role === 'rider') return <Redirect href="/rider" />;
  if (needsOnboarding) return <Redirect href="/onboarding" />;
  return <Redirect href="/home" />;
}
