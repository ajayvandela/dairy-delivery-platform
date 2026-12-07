// Razorpay checkout, shown in a WebView of our own hosted page (GET /pay/:paymentId).
// The page posts one of these messages back to the app:
//   success   the server verified the signature and credited the wallet
//   failed    Razorpay declined, or the signature check failed
//   dismissed the customer closed the payment sheet
//   pending   the verify call didn't get through; the webhook will credit the wallet instead
// The wallet is only ever credited on the server, so the app just refreshes and reports.
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { rupees } from '../lib/format';
import { colors } from '../theme';

export default function Checkout() {
  const { url, paymentId } = useLocalSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const [done, setDone] = useState(false);

  const refreshWallet = () => Promise.all(['home', 'wallet', 'statement', 'offers'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const backToWallet = () => router.dismissTo('/wallet');

  async function onMessage(event) {
    let msg;
    try { msg = JSON.parse(event.nativeEvent.data); } catch { return; }
    if (done) return; // the page can report twice (e.g. a reload after success)

    if (msg.type === 'success') {
      setDone(true);
      await refreshWallet();
      const bonus = msg.bonus_paise > 0 ? ` plus a ${rupees(msg.bonus_paise)} bonus` : '';
      const text = msg.amount_paise ? `${rupees(msg.amount_paise)}${bonus} added to your wallet.` : 'Your wallet is up to date.';
      Alert.alert('Payment successful', text, [{ text: 'OK', onPress: backToWallet }]);
    } else if (msg.type === 'pending') {
      setDone(true);
      // Ask the server once more: the webhook may already have credited it.
      const p = await api(`/payments/${paymentId}`).catch(() => null);
      await refreshWallet();
      Alert.alert(
        p?.status === 'paid' ? 'Payment successful' : 'Payment is processing',
        p?.status === 'paid' ? 'Your wallet has been updated.' : "If money was taken, your wallet will update within a few minutes. You won't be charged twice.",
        [{ text: 'OK', onPress: backToWallet }],
      );
    } else if (msg.type === 'failed') {
      Alert.alert('Payment failed', msg.message || 'Nothing was charged. You can try again.');
    } else if (msg.type === 'dismissed') {
      router.back();
    }
  }

  // UPI apps open through upi:// or intent:// links, which the WebView can't load itself.
  function onShouldStartLoadWithRequest(req) {
    if (/^(https?|about|data|blob):/.test(req.url)) return true;
    Linking.openURL(req.url).catch(() => Alert.alert('App not found', 'Install a UPI app, or pay by card instead.'));
    return false;
  }

  return (
    <WebView
      source={{ uri: url }}
      onMessage={onMessage}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled
      setSupportMultipleWindows={false}
      startInLoadingState
      renderLoading={() => (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.milk }}>
          <ActivityIndicator size="large" color={colors.ink} />
        </View>
      )}
      style={{ backgroundColor: colors.milk }}
    />
  );
}
