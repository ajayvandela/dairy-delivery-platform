// Plan actions that need a conversation with the customer (confirm, explain the cutoff).
import { Alert } from 'react-native';
import { api } from './api';

// Skip one day. If that day locked at the cutoff, the server says so and names the next open
// day; we ask before skipping that day instead (never silently skip a different day).
export function skipDay({ date, label, onDone }) {
  const send = async (day) => {
    try {
      const r = await api('/me/skips', { method: 'POST', body: { date: day } });
      await onDone?.();
      Alert.alert('Skipped', r.message);
    } catch (e) {
      if (e.code === 'date_locked' && e.details?.nextAvailableDate) {
        Alert.alert(
          `${label} is locked`,
          `${e.message} Do you want to skip ${e.details.nextAvailableLabel} instead?`,
          [
            { text: 'No, keep it', style: 'cancel' },
            { text: `Skip ${e.details.nextAvailableLabel}`, onPress: () => send(e.details.nextAvailableDate) },
          ],
        );
      } else {
        Alert.alert("Couldn't skip", e.message);
      }
    }
  };

  Alert.alert(`Skip ${label}?`, "You won't get a delivery or be charged for that day.", [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Skip', style: 'destructive', onPress: () => send(date) },
  ]);
}

export async function undoSkip({ date, onDone }) {
  try {
    const r = await api(`/me/skips/${date}`, { method: 'DELETE' });
    await onDone?.();
    Alert.alert('Back on', r.message);
  } catch (e) {
    Alert.alert("Couldn't undo", e.message);
  }
}
