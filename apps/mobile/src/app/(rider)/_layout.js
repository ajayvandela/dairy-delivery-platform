// Rider screens: route list, stop detail, load summary. Dark, high contrast, large targets.
import { Redirect, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from '../../lib/auth';
import { useSyncTriggers } from '../../offline/useSyncTriggers';
import { fonts, rider } from '../../theme';

export default function RiderLayout() {
  const { token, user } = useAuth();
  useSyncTriggers();
  if (!token) return <Redirect href="/login" />;
  if (user?.role !== 'rider') return <Redirect href="/" />;

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: rider.bg },
          headerStyle: { backgroundColor: rider.bg },
          headerTintColor: rider.text,
          headerTitleStyle: { fontFamily: fonts.displayMedium, fontSize: 18, color: rider.text },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="route" options={{ headerShown: false }} />
        <Stack.Screen name="stop/[id]" options={{ title: 'Stop' }} />
        <Stack.Screen name="load" options={{ title: 'Load at the hub' }} />
      </Stack>
    </>
  );
}
