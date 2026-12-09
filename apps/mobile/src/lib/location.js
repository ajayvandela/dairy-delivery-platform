// GPS for proof of delivery. Best effort and quick: the rider never waits more than a few
// seconds. With no permission or no fix, the action is still saved (without coordinates).
import * as Location from 'expo-location';

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

export async function askLocationPermission() {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

// Returns { lat, lng, accuracy } or null.
export async function proofLocation() {
  try {
    const { granted } = await Location.getForegroundPermissionsAsync();
    if (!granted) return null;
    const fix = (await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 4000))
      || (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 }));
    if (!fix) return null;
    return { lat: fix.coords.latitude, lng: fix.coords.longitude, accuracy: fix.coords.accuracy ?? null };
  } catch {
    return null;
  }
}
