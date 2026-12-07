import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, LinkText, Screen, T } from '../components/ui';
import { colors, radius, space } from '../theme';

export default function Otp() {
  const router = useRouter();
  const { phone } = useLocalSearchParams();
  const signIn = useAuth((s) => s.signIn);
  const qc = useQueryClient();
  const [otp, setOtp] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  async function verify(code = otp) {
    if (code.length !== 6) return;
    setError(null);
    setLoading(true);
    try {
      const session = await api('/auth/otp/verify', { method: 'POST', body: { phone, otp: code } });
      qc.clear(); // start clean: no cached screens from a previous session
      await signIn(session);
      router.replace('/');
    } catch (e) {
      setError(e.message);
      setLoading(false);
    }
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ marginTop: space.xxl }}>
        <T variant="title">Enter the 6-digit code</T>
        <T color={colors.slate} style={{ marginTop: space.sm }}>Sent to +91 {phone}</T>

        <TextInput
          value={otp}
          onChangeText={(v) => {
            const code = v.replace(/\D/g, '').slice(0, 6);
            setOtp(code);
            if (code.length === 6) verify(code);
          }}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          autoFocus
          maxLength={6}
          accessibilityLabel="One-time code"
          style={[styles.code, error && { borderColor: colors.chilli }]}
        />
        {error ? <T variant="small" color={colors.chilli}>{error}</T> : null}

        <View style={styles.demo}>
          <T variant="small" color={colors.ink}>Demo build: the code is always 123456.</T>
        </View>

        <Button title="Verify and continue" onPress={() => verify()} loading={loading} disabled={otp.length !== 6} style={{ marginTop: space.xl }} />
        <View style={{ marginTop: space.lg, alignItems: 'center' }}>
          <LinkText title="Use a different number" onPress={() => router.back()} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  code: { marginTop: space.xl, marginBottom: space.sm, height: 64, borderWidth: 1, borderColor: colors.line, borderRadius: radius.control, backgroundColor: colors.surface, fontSize: 30, letterSpacing: 14, textAlign: 'center', color: colors.text },
  demo: { marginTop: space.lg, padding: space.md, borderRadius: radius.control, backgroundColor: colors.marigoldSoft },
});
