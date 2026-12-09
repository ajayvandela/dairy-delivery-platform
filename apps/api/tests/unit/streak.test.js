import { describe, it, expect } from 'vitest';
import { computeStreak, milestonesReached, streakEffect } from '../../src/domain/streak.js';

const d = (date, status, failure_reason = null) => ({ delivery_date: date, status, failure_reason });

describe('computeStreak', () => {
  it('counts consecutive delivered days', () => {
    const r = computeStreak([d('2026-12-01', 'delivered'), d('2026-12-02', 'delivered'), d('2026-12-03', 'delivered')]);
    expect(r).toEqual({ current: 3, longest: 3, lastDate: '2026-12-03' });
  });

  it('a vacation or skip freezes the streak (no break, no growth)', () => {
    const r = computeStreak([
      d('2026-12-01', 'delivered'),
      d('2026-12-02', 'skipped'),
      d('2026-12-03', 'skipped'),
      d('2026-12-04', 'delivered'),
    ]);
    expect(r.current).toBe(2);
  });

  it('days with no delivery row (e.g. alternate-day plans) do not break it', () => {
    const r = computeStreak([d('2026-12-01', 'delivered'), d('2026-12-03', 'delivered'), d('2026-12-05', 'delivered')]);
    expect(r.current).toBe(3);
  });

  it('a failed payment (insufficient balance) breaks the streak', () => {
    const r = computeStreak([
      d('2026-12-01', 'delivered'),
      d('2026-12-02', 'delivered'),
      d('2026-12-03', 'skipped', 'insufficient_balance'),
      d('2026-12-04', 'delivered'),
    ]);
    expect(r).toMatchObject({ current: 1, longest: 2 });
  });

  it('customer-side failures (unavailable, gate locked) break the streak', () => {
    expect(computeStreak([d('2026-12-01', 'delivered'), d('2026-12-02', 'not_delivered', 'gate_locked')]).current).toBe(0);
    expect(computeStreak([d('2026-12-01', 'delivered'), d('2026-12-02', 'not_delivered', 'customer_unavailable')]).current).toBe(0);
  });

  it('our failures (missed window, address not found) freeze the streak', () => {
    const r = computeStreak([
      d('2026-12-01', 'delivered'),
      d('2026-12-02', 'not_delivered', 'missed_delivery_window'),
      d('2026-12-03', 'not_delivered', 'address_not_found'),
      d('2026-12-04', 'delivered'),
    ]);
    expect(r.current).toBe(2);
  });

  it('pending deliveries are ignored', () => {
    expect(computeStreak([d('2026-12-01', 'delivered'), d('2026-12-02', 'pending')]).current).toBe(1);
  });

  it('sorts history by date before counting', () => {
    const r = computeStreak([d('2026-12-03', 'delivered'), d('2026-12-01', 'not_delivered', 'gate_locked'), d('2026-12-02', 'delivered')]);
    expect(r.current).toBe(2);
  });

  it('empty history is a zero streak', () => {
    expect(computeStreak([])).toEqual({ current: 0, longest: 0, lastDate: null });
  });
});

describe('milestonesReached', () => {
  const milestones = [
    { id: 'm7', streak_days: 7, is_active: true },
    { id: 'm30', streak_days: 30, is_active: true },
    { id: 'm90', streak_days: 90, is_active: false },
  ];

  it('returns milestones reached and not yet earned', () => {
    expect(milestonesReached(8, milestones, []).map((m) => m.id)).toEqual(['m7']);
  });

  it('never returns a milestone already earned', () => {
    expect(milestonesReached(31, milestones, ['m7']).map((m) => m.id)).toEqual(['m30']);
  });

  it('ignores inactive milestones', () => {
    expect(milestonesReached(100, milestones, ['m7', 'm30'])).toEqual([]);
  });
});

describe('streakEffect', () => {
  it('labels each kind of day the way computeStreak treats it', () => {
    expect(streakEffect(d('2026-12-01', 'delivered'))).toBe('counts');
    expect(streakEffect(d('2026-12-01', 'pending'))).toBe('pending');
    expect(streakEffect(d('2026-12-01', 'skipped'))).toBe('pauses');
    expect(streakEffect(d('2026-12-01', 'skipped', 'insufficient_balance'))).toBe('resets');
    expect(streakEffect(d('2026-12-01', 'not_delivered', 'gate_locked'))).toBe('resets');
    expect(streakEffect(d('2026-12-01', 'not_delivered', 'missed_delivery_window'))).toBe('pauses');
    expect(streakEffect(d('2026-12-01', 'not_delivered', 'address_not_found'))).toBe('pauses');
  });
});
