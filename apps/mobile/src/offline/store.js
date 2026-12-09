// The rider's offline queue.
//
// A Delivered / Not delivered tap is saved on the phone first (SQLite), shown on screen at
// once, and sent to the server whenever there is a connection: right after the tap, when the
// network comes back, when the app returns to the foreground, and every 30 seconds.
//
// Each action gets a client_action_id when it is made. If a sync request is lost halfway
// (the server applied it but the reply never arrived), the same action is simply sent again;
// the server recognises the id and returns the stored result. Nothing is applied twice.
//
// Timing: the server must know when the tap really happened (the 7 AM lockout), without
// trusting the phone's clock. So each action stores performance.now() at the tap, a
// monotonic clock that changing the phone's time does not affect. At sync time we send the
// elapsed milliseconds since the tap. performance.now() restarts with the app, so we also
// store which app launch (BOOT_ID) measured it; after a restart we can't use it, and the
// server falls back to the phone clock, corrected by how wrong the phone clock is at sync.
import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { queryClient } from '../lib/queryClient';

const BOOT_ID = Crypto.randomUUID(); // a new id every time the app starts
const BATCH_SIZE = 50;

let dbPromise = null;
function db() {
  dbPromise ||= (async () => {
    const d = await SQLite.openDatabaseAsync('rider.db');
    await d.execAsync(`
      CREATE TABLE IF NOT EXISTS actions (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,  -- the order the rider tapped in
        client_action_id TEXT NOT NULL UNIQUE,
        rider_id TEXT NOT NULL,                 -- only this rider's actions are ever sent
        delivery_id TEXT NOT NULL,
        type TEXT NOT NULL,                     -- mark_delivered | mark_not_delivered
        payload TEXT NOT NULL,                  -- JSON: reason, GPS, bottles collected
        recorded_at TEXT NOT NULL,              -- phone clock at the tap (not trusted alone)
        mono_at REAL NOT NULL,                  -- performance.now() at the tap
        boot_id TEXT NOT NULL,                  -- the app launch that measured mono_at
        state TEXT NOT NULL DEFAULT 'queued',   -- queued | applied | rejected
        reason TEXT                             -- why the server rejected it
      );
      CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Finished actions are only kept for a couple of days, for the screen.
    await d.runAsync("DELETE FROM actions WHERE state != 'queued' AND recorded_at < ?", [
      new Date(Date.now() - 2 * 86400000).toISOString(),
    ]);
    return d;
  })();
  return dbPromise;
}

const riderId = () => useAuth.getState().user?.id;

export const useRiderQueue = create((set, get) => ({
  actions: [], // this rider's actions, oldest first
  online: true,
  syncing: false,
  lastSyncAt: null,
  lastError: null,

  async load() {
    const rows = await (await db()).getAllAsync('SELECT * FROM actions WHERE rider_id = ? ORDER BY seq', [riderId()]);
    set({ actions: rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) })) });
  },

  // Save a tap. It shows on screen straight away and is sent when possible.
  async enqueue({ deliveryId, type, payload }) {
    const d = await db();
    await d.runAsync(
      `INSERT INTO actions (client_action_id, rider_id, delivery_id, type, payload, recorded_at, mono_at, boot_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [Crypto.randomUUID(), riderId(), deliveryId, type, JSON.stringify(payload), new Date().toISOString(), performance.now(), BOOT_ID],
    );
    await get().load();
    get().sync(); // don't wait: the rider moves on to the next stop
  },

  // Take back a tap that has not been sent yet (e.g. pressed on the wrong stop).
  async undo(clientActionId) {
    if (get().syncing) return false; // it may be on its way to the server right now
    await (await db()).runAsync("DELETE FROM actions WHERE client_action_id = ? AND state = 'queued'", [clientActionId]);
    await get().load();
    return true;
  },

  // Send queued actions in the order they were made. Returns the actions the server rejected.
  async sync() {
    if (get().syncing || !riderId()) return [];
    const queued = get().actions.filter((a) => a.state === 'queued');
    if (queued.length === 0) return [];

    set({ syncing: true });
    const rejected = [];
    try {
      for (let i = 0; i < queued.length; i += BATCH_SIZE) {
        const batch = queued.slice(i, i + BATCH_SIZE);
        const now = performance.now();
        const res = await api('/rider/sync', {
          method: 'POST',
          timeoutMs: 20000,
          body: {
            client_sent_at: new Date().toISOString(),
            actions: batch.map((a) => ({
              client_action_id: a.client_action_id,
              delivery_id: a.delivery_id,
              type: a.type,
              payload: a.payload,
              client_recorded_at: a.recorded_at,
              // Only valid if this app launch measured the tap (see the note at the top).
              client_elapsed_ms: a.boot_id === BOOT_ID ? Math.max(0, Math.round(now - a.mono_at)) : undefined,
            })),
          },
        });
        const d = await db();
        for (const r of res.results) {
          await d.runAsync('UPDATE actions SET state = ?, reason = ? WHERE client_action_id = ?', [r.result, r.reason ?? null, r.client_action_id]);
          if (r.result === 'rejected') rejected.push(r);
        }
      }
      set({ lastSyncAt: new Date().toISOString(), lastError: null, online: true });
    } catch (e) {
      // Still offline, or the server is waking up: everything stays queued for the next try.
      set({ lastError: e.message, online: e.status !== 0 });
    } finally {
      await get().load();
      set({ syncing: false });
      queryClient.invalidateQueries({ queryKey: ['rider-route'] });
    }
    return rejected;
  },

  setOnline(online) {
    set({ online });
  },
}));

// The latest local action for a stop, if any (what the rider last did on this phone).
export function latestActionFor(actions, deliveryId) {
  for (let i = actions.length - 1; i >= 0; i -= 1) if (actions[i].delivery_id === deliveryId) return actions[i];
  return null;
}

// A small key-value store in the same database: the last route downloaded, for offline starts.
export async function cacheGet(key) {
  const row = await (await db()).getFirstAsync('SELECT value FROM cache WHERE key = ?', [key]);
  return row ? JSON.parse(row.value) : null;
}

export async function cacheSet(key, value) {
  await (await db()).runAsync('INSERT OR REPLACE INTO cache (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);
}

export async function cacheClear() {
  await (await db()).runAsync('DELETE FROM cache');
}
