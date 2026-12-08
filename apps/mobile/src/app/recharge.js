// Recharge: pick an amount, see any bonus the server will add, then pay in the checkout WebView.
// The bonus shown here comes from /me/wallet/quote, the same rule the server applies on payment.
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '../lib/api';
import { useOffers } from '../lib/queries';
import { rupees } from '../lib/format';
import { Banner, Button, Chips, Field, Screen, Section, T } from '../components/ui';
import { colors, space } from '../theme';

const PRESETS = [50000, 100000, 200000, 500000]; // ₹500, ₹1,000, ₹2,000, ₹5,000
const MIN = 10000;
const MAX = 2000000;

export default function Recharge() {
  const router = useRouter();
  const offers = useOffers();
  const [amount, setAmount] = useState(100000);
  const [custom, setCustom] = useState('');
  const [quote, setQuote] = useState(null);
  const [starting, setStarting] = useState(false);

  const customPaise = custom ? Math.round(Number(custom) * 100) : null;
  const value = customPaise ?? amount;
  const valid = Number.isInteger(value) && value >= MIN && value <= MAX;

  // Ask the server what this amount earns. A short delay avoids a request per keystroke.
  useEffect(() => {
    if (!valid) { setQuote(null); return undefined; }
    let live = true;
    const timer = setTimeout(() => {
      api('/me/wallet/quote', { method: 'POST', body: { amount_paise: value } })
        .then((q) => { if (live) setQuote(q); })
        .catch(() => { if (live) setQuote(null); });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [value, valid]);

  async function pay() {
    setStarting(true);
    try {
      const order = await api('/payments/orders', { method: 'POST', body: { amount_paise: value } });
      router.push({ pathname: '/checkout', params: { url: order.checkout_url, paymentId: order.payment_id } });
    } catch (e) {
      Alert.alert("Couldn't start the payment", e.message);
    } finally {
      setStarting(false);
    }
  }

  const bonuses = offers.data?.recharge_bonuses ?? [];

  return (
    <Screen edges={['bottom']}>
      <Section title="Amount" style={{ marginTop: 0 }}>
        <Chips
          options={PRESETS.map((p) => ({ value: p, label: rupees(p) }))}
          value={custom ? null : amount}
          onChange={(p) => { setAmount(p); setCustom(''); }}
        />
        <Field
          label="Or enter an amount (₹)"
          value={custom}
          onChangeText={(t) => setCustom(t.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          maxLength={5}
          placeholder="e.g. 1500"
          error={custom && !valid ? `Enter between ${rupees(MIN)} and ${rupees(MAX)}` : null}
          style={{ marginTop: space.lg }}
        />
      </Section>

      {bonuses.length ? (
        <Section title="Recharge offers">
          {bonuses.map((o) => (
            <View key={o.id} style={{ marginBottom: space.sm, opacity: o.available ? 1 : 0.55 }}>
              <T variant="subheading">{o.name}</T>
              <T variant="small" color={colors.slate}>
                {o.available
                  ? `Recharge ${rupees(o.min_recharge_paise)} or more and get ${rupees(o.bonus_paise)} extra.`
                  : 'Already used on your account.'}
              </T>
            </View>
          ))}
        </Section>
      ) : null}

      {valid ? (
        <View style={{ marginTop: space.xl }}>
          {quote?.bonusPaise > 0 ? (
            <Banner tone="success" title={`+ ${rupees(quote.bonusPaise)} bonus`}>
              {quote.offer.name}: you pay {rupees(value)} and get {rupees(quote.totalCreditPaise)} in your wallet.
            </Banner>
          ) : null}
          <Button title={`Pay ${rupees(value)}`} onPress={pay} loading={starting} style={{ marginTop: space.lg }} />
          <T variant="tiny" color={colors.slate} style={{ marginTop: space.sm, textAlign: 'center' }}>
            Razorpay test mode. Use card 4111 1111 1111 1111 or UPI success@razorpay.
          </T>
        </View>
      ) : null}
    </Screen>
  );
}
