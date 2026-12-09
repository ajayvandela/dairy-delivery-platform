import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { api } from '../lib/api';
import { Button, T } from '../components/ui';
import { Bottle } from '../components/Bottle';
import { colors, radius, space } from '../theme';

export default function Login() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const digits = phone.replace(/\D/g, '');

  async function sendOtp() {
    setError(null);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setError('Enter your 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      await api('/auth/otp/request', { method: 'POST', body: { phone: digits } });
      router.push({ pathname: '/otp', params: { phone: digits } });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.ink }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        {/* "padding" on both platforms: the sheet with the phone field moves up above the keyboard. */}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <View style={styles.top}>
            <View style={styles.bottles}>
              <Bottle size={64} />
              <Bottle size={52} category="milk" />
              <Bottle size={40} category="curd" />
            </View>
            <T variant="hero" color={colors.onInk}>Worli Dairy</T>
            <T color={colors.onInkMuted} style={{ marginTop: space.sm, maxWidth: 300 }}>
              Fresh milk at your door between 5 and 7 every morning.
            </T>
          </View>

          <View style={styles.sheet}>
            <T variant="heading">Sign in with your mobile number</T>
            <View style={[styles.phoneRow, error && { borderColor: colors.chilli }]}>
              <T variant="subheading" color={colors.slate}>+91</T>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="98765 43210"
                placeholderTextColor="#98A4B5"
                keyboardType="number-pad"
                maxLength={11}
                autoFocus
                accessibilityLabel="Mobile number"
                style={styles.phoneInput}
                onSubmitEditing={sendOtp}
              />
            </View>
            {error ? <T variant="small" color={colors.chilli} style={{ marginTop: space.sm }}>{error}</T> : null}
            <Button title="Send OTP" onPress={sendOtp} loading={loading} style={{ marginTop: space.lg }} />
            <T variant="tiny" color={colors.slate} style={{ marginTop: space.md }}>
              Riders sign in here too. Admins use the web panel.
            </T>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flex: 1, justifyContent: 'flex-end', padding: space.xl, paddingBottom: space.xxl },
  bottles: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md, marginBottom: space.xl },
  sheet: { backgroundColor: colors.milk, borderTopLeftRadius: radius.hero, borderTopRightRadius: radius.hero, padding: space.xl, paddingBottom: space.xxl },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg, minHeight: 56, borderWidth: 1, borderColor: colors.line, borderRadius: radius.control, backgroundColor: colors.surface, paddingHorizontal: space.lg },
  phoneInput: { flex: 1, fontSize: 20, letterSpacing: 1, color: colors.text, minHeight: 56 },
});
