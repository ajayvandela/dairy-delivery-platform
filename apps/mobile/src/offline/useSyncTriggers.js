// Starts the rider's sync loop while the rider screens are open:
// when the network comes back, when the app returns to the foreground, and every 30 seconds.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useRiderQueue } from './store';

export function useSyncTriggers() {
  useEffect(() => {
    const q = useRiderQueue.getState();
    q.load().then(() => useRiderQueue.getState().sync());

    let wasOnline = true;
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      // isInternetReachable is null while unknown; only a clear "false" counts as offline.
      const online = Boolean(state.isConnected) && state.isInternetReachable !== false;
      useRiderQueue.getState().setOnline(online);
      if (online && !wasOnline) useRiderQueue.getState().sync();
      wasOnline = online;
    });

    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') useRiderQueue.getState().sync();
    });

    const timer = setInterval(() => useRiderQueue.getState().sync(), 30 * 1000);

    return () => {
      unsubscribeNet();
      appState.remove();
      clearInterval(timer);
    };
  }, []);
}
