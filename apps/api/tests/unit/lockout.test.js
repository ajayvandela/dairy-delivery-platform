import { describe, it, expect } from 'vitest';
import { resolveActionTime, checkActionTiming } from '../../src/domain/lockout.js';
import { atIst } from '../../src/domain/time.js';

const lockoutAt = atIst('2026-12-09', '07:00');
const dayStart = atIst('2026-12-09', '00:00');
const graceMinutes = 120;

describe('resolveActionTime: when did the rider really act?', () => {
  it('uses the monotonic elapsed time when the app sends it (ignores the phone clock)', () => {
    const serverReceivedAt = atIst('2026-12-09', '07:20');
    const r = resolveActionTime({
      serverReceivedAt,
      clientElapsedMs: 25 * 60 * 1000, // acted 25 minutes before sync
      clientRecordedAt: atIst('2026-12-09', '05:00'), // phone clock was wound back: ignored
    });
    expect(r.source).toBe('monotonic');
    expect(r.actionAt.toISOString()).toBe(atIst('2026-12-09', '06:55').toISOString());
  });

  it('without monotonic time, corrects the phone clock by its error measured at sync', () => {
    // Phone clock is 5 minutes slow: tap shows 6:50 (really 6:55), sync sent at "7:15" (really 7:20).
    const r = resolveActionTime({
      serverReceivedAt: atIst('2026-12-09', '07:20'),
      clientRecordedAt: atIst('2026-12-09', '06:50'),
      clientSentAt: atIst('2026-12-09', '07:15'),
    });
    expect(r.source).toBe('device_clock_corrected');
    expect(r.actionAt.toISOString()).toBe(atIst('2026-12-09', '06:55').toISOString());
  });

  it('a wound-back phone clock cancels out: the real tap time is recovered', () => {
    // Real tap 7:05, sync 7:10. Phone clock set 1 hour back shows 6:05 and 6:10.
    const r = resolveActionTime({
      serverReceivedAt: atIst('2026-12-09', '07:10'),
      clientRecordedAt: atIst('2026-12-09', '06:05'),
      clientSentAt: atIst('2026-12-09', '06:10'),
    });
    expect(r.actionAt.toISOString()).toBe(atIst('2026-12-09', '07:05').toISOString());
  });

  it('ignores a phone time that has nothing to check it against', () => {
    const serverReceivedAt = atIst('2026-12-09', '07:10');
    const r = resolveActionTime({ serverReceivedAt, clientRecordedAt: atIst('2026-12-09', '06:00') });
    expect(r).toEqual({ actionAt: serverReceivedAt, source: 'server' });
  });

  it('never accepts an action time in the future: clamps to when the server received it', () => {
    const serverReceivedAt = atIst('2026-12-09', '06:30');
    const r = resolveActionTime({ serverReceivedAt, clientRecordedAt: atIst('2026-12-09', '09:00') });
    expect(r.actionAt.toISOString()).toBe(serverReceivedAt.toISOString());
  });

  it('with no client timing at all, uses the server receive time', () => {
    const serverReceivedAt = atIst('2026-12-09', '06:30');
    expect(resolveActionTime({ serverReceivedAt }).source).toBe('server');
  });
});

describe('checkActionTiming: can this delivery be accepted?', () => {
  const base = { lockoutAt, dayStart, graceMinutes };

  it('accepts anything the server receives before 7:00, whatever the phone says', () => {
    const r = checkActionTiming({ ...base, receivedAt: atIst('2026-12-09', '06:59'), actionAt: atIst('2026-12-09', '06:59') });
    expect(r).toEqual({ ok: true, lateSync: false });
  });

  it('rejects a live action received at 7:01', () => {
    const t = atIst('2026-12-09', '07:01');
    const r = checkActionTiming({ ...base, receivedAt: t, actionAt: t });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('missed_delivery_window');
  });

  it('accepts an offline action done at 6:55 that syncs at 7:20 (within grace)', () => {
    const r = checkActionTiming({ ...base, receivedAt: atIst('2026-12-09', '07:20'), actionAt: atIst('2026-12-09', '06:55') });
    expect(r).toEqual({ ok: true, lateSync: true });
  });

  it('rejects an offline action done at 6:55 that syncs after the grace window (9:30)', () => {
    const r = checkActionTiming({ ...base, receivedAt: atIst('2026-12-09', '09:30'), actionAt: atIst('2026-12-09', '06:55') });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('sync_too_late');
  });

  it('rejects an action claimed before the delivery day even started', () => {
    const r = checkActionTiming({ ...base, receivedAt: atIst('2026-12-09', '07:10'), actionAt: atIst('2026-12-08', '23:00') });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('implausible_time');
  });

  it('a phone with its clock wound back cannot sneak in a late delivery', () => {
    // Rider actually tapped at 7:15 (monotonic says 5 min before a 7:20 sync), phone clock shows 6:40.
    const receivedAt = atIst('2026-12-09', '07:20');
    const { actionAt } = resolveActionTime({
      serverReceivedAt: receivedAt,
      clientElapsedMs: 5 * 60 * 1000,
      clientRecordedAt: atIst('2026-12-09', '06:40'),
    });
    expect(checkActionTiming({ ...base, receivedAt, actionAt }).ok).toBe(false);
  });
});
