import { describe, it, expect } from 'vitest';
import { deliversOn, quantityOn, isOnVacation, isoWeekday } from '../../src/domain/schedule.js';

const sub = (over = {}) => ({
  id: 's1',
  quantity: 2,
  frequency: 'daily',
  weekdays: null,
  start_date: '2026-12-01',
  end_date: null,
  status: 'active',
  ...over,
});

describe('deliversOn', () => {
  it('daily delivers every day from the start date', () => {
    expect(deliversOn(sub(), '2026-11-30')).toBe(false);
    expect(deliversOn(sub(), '2026-12-01')).toBe(true);
    expect(deliversOn(sub(), '2026-12-25')).toBe(true);
  });

  it('alternate days counts from the start date', () => {
    const s = sub({ frequency: 'alternate_days' });
    expect(deliversOn(s, '2026-12-01')).toBe(true);
    expect(deliversOn(s, '2026-12-02')).toBe(false);
    expect(deliversOn(s, '2026-12-03')).toBe(true);
    expect(deliversOn(s, '2027-01-01')).toBe(false); // 31 days after start: odd
  });

  it('chosen weekdays uses ISO weekdays (1 = Monday)', () => {
    expect(isoWeekday('2026-12-07')).toBe(1); // a Monday
    const s = sub({ frequency: 'weekdays', weekdays: [1, 3, 5] });
    expect(deliversOn(s, '2026-12-07')).toBe(true); // Mon
    expect(deliversOn(s, '2026-12-08')).toBe(false); // Tue
    expect(deliversOn(s, '2026-12-09')).toBe(true); // Wed
  });

  it('stops after the end date', () => {
    const s = sub({ end_date: '2026-12-10' });
    expect(deliversOn(s, '2026-12-10')).toBe(true);
    expect(deliversOn(s, '2026-12-11')).toBe(false);
  });

  it('a cancelled subscription with no end date never delivers', () => {
    expect(deliversOn(sub({ status: 'cancelled' }), '2026-12-05')).toBe(false);
  });
});

describe('quantityOn', () => {
  const changes = [
    { subscription_id: 's1', effective_from: '2026-12-10', quantity: 3 },
    { subscription_id: 's1', effective_from: '2026-12-20', quantity: 1 },
    { subscription_id: 'other', effective_from: '2026-12-05', quantity: 9 },
  ];

  it('uses the base quantity before any change', () => {
    expect(quantityOn(sub(), changes, '2026-12-09')).toBe(2);
  });

  it('uses the latest change that has taken effect', () => {
    expect(quantityOn(sub(), changes, '2026-12-10')).toBe(3);
    expect(quantityOn(sub(), changes, '2026-12-19')).toBe(3);
    expect(quantityOn(sub(), changes, '2026-12-25')).toBe(1);
  });
});

describe('isOnVacation', () => {
  const vacations = [
    { start_date: '2026-12-10', end_date: '2026-12-12', cancelled_at: null },
    { start_date: '2026-12-20', end_date: '2026-12-22', cancelled_at: '2026-12-01T00:00:00Z' },
  ];

  it('is true inside a range, inclusive of both ends', () => {
    expect(isOnVacation(vacations, '2026-12-10')).toBe(true);
    expect(isOnVacation(vacations, '2026-12-12')).toBe(true);
    expect(isOnVacation(vacations, '2026-12-13')).toBe(false);
  });

  it('ignores cancelled vacations', () => {
    expect(isOnVacation(vacations, '2026-12-21')).toBe(false);
  });
});
