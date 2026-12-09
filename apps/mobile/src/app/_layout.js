import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  useFonts, BricolageGrotesque_400Regular, BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold,
} from '@expo-google-fonts/bricolage-grotesque';
import { useAuth } from '../lib/auth';
import { queryClient } from '../lib/queryClient';
import { colors, fonts } from '../theme';

SplashScreen.preventAutoHideAsync();


// Screens pushed on top of the tabs get a simple header with a back button.
const pushed = (title) => ({
  headerShown: true,
  title,
  headerStyle: { backgroundColor: colors.milk },
  headerTitleStyle: { fontFamily: fonts.displayMedium, fontSize: 18, color: colors.text },
  headerTintColor: colors.ink,
  headerShadowVisible: false,
});

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ BricolageGrotesque_400Regular, BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold });
  const ready = useAuth((s) => s.ready);

  useEffect(() => {
    useAuth.getState().load();
  }, []);

  useEffect(() => {
    if (fontsLoaded && ready) SplashScreen.hideAsync();
  }, [fontsLoaded, ready]);

  if (!fontsLoaded || !ready) return null;

  return (
    <SafeAreaProvider>
      {/* Android draws edge-to-edge, so the OS no longer shrinks the screen for the keyboard.
          KeyboardProvider tracks the keyboard so screens can keep inputs visible. */}
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.milk } }}>
            <Stack.Screen name="subscribe" options={pushed('Add a product')} />
            <Stack.Screen name="subscription/[id]" options={pushed('Subscription')} />
            <Stack.Screen name="vacation" options={pushed('Plan a vacation')} />
            <Stack.Screen name="addon" options={pushed('Extra for one day')} />
            <Stack.Screen name="recharge" options={pushed('Recharge wallet')} />
            <Stack.Screen name="checkout" options={pushed('Pay securely')} />
            <Stack.Screen name="statement" options={pushed('Monthly statement')} />
            <Stack.Screen name="notifications" options={pushed('Notifications')} />
            <Stack.Screen name="rewards" options={pushed('Streak and rewards')} />
            <Stack.Screen name="edit-address" options={pushed('Address and instructions')} />
          </Stack>
        </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
