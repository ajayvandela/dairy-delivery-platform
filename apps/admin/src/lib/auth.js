// The signed-in admin. Kept in localStorage so a refresh keeps you signed in.
import { useSyncExternalStore } from 'react';

const KEY = 'worli-admin-session';
let session = JSON.parse(localStorage.getItem(KEY) || 'null');
const listeners = new Set();

export function getSession() {
  return session;
}

export function setSession(next) {
  session = next;
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}

export function useSession() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getSession);
}
