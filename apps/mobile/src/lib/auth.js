// Signed-in user and token, kept in the phone's secure storage between launches.
import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';

const KEY = 'worli-session';

export const useAuth = create((set) => ({
  ready: false, // true once we've read secure storage
  token: null,
  user: null, // { id, role, name, phone }
  needsOnboarding: false,

  async load() {
    try {
      const saved = await SecureStore.getItemAsync(KEY);
      if (saved) set({ ...JSON.parse(saved) });
    } finally {
      set({ ready: true });
    }
  },

  async signIn({ token, user, needsOnboarding = false }) {
    const session = { token, user, needsOnboarding };
    await SecureStore.setItemAsync(KEY, JSON.stringify(session));
    set(session);
  },

  async finishOnboarding(name) {
    set((s) => {
      const session = { token: s.token, user: { ...s.user, name }, needsOnboarding: false };
      SecureStore.setItemAsync(KEY, JSON.stringify(session));
      return session;
    });
  },

  async signOut() {
    await SecureStore.deleteItemAsync(KEY);
    set({ token: null, user: null, needsOnboarding: false });
  },
}));
