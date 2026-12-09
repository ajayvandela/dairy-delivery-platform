import { describe, it, expect } from 'vitest';
import {
  istDate,
  addDays,
  atIst,
  cutoffInstantFor,
  isDateLocked,
  firstEditableDate,
  lockoutInstantFor,
  isPastLockout,
  describeChangeTiming,
} from '../../src/domain/time.js';

const settings = { order_cutoff_time: '20:00:00', rider_lockout_time: '07:00:00' };

// Helper: build an instant from an IST wall-clock time.
const ist = (date, time) => atIst(date, time);

describe('IST dates', () => {
  it('uses the IST calendar date even when UTC is still on the previous day', () => {
    // 2026-12-08 00:30 IST is 2026-12-07 19:00 UTC
    expect(istDate(new Date('2026-12-07T19:00:00Z'))).toBe('2026-12-08');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('builds an instant from an IST wall-clock time', () => {
    expect(ist('2026-12-08', '20:00').toISOString()).toBe('2026-12-08T14:30:00.000Z');
  });
});

describe('order cutoff (8 PM IST the night before)', () => {
  it('the cutoff for a delivery date is 8 PM IST on the previous day', () => {
    expect(cutoffInstantFor('2026-12-09', settings).toISOString()).toBe('2026-12-08T14:30:00.000Z');
  });

  it('at 7:59 PM tomorrow is still editable', () => {
    const now = ist('2026-12-08', '19:59');
    expect(isDateLocked('2026-12-09', now, settings)).toBe(false);
    expect(firstEditableDate(now, settings)).toBe('2026-12-09');
  });

  it('at exactly 8:00 PM tomorrow is locked', () => {
    const now = ist('2026-12-08', '20:00');
    expect(isDateLocked('2026-12-09', now, settings)).toBe(true);
    expect(firstEditableDate(now, settings)).toBe('2026-12-10');
  });

  it('at 8:05 PM changes apply from the day after tomorrow', () => {
    const now = ist('2026-12-08', '20:05');
    expect(firstEditableDate(now, settings)).toBe('2026-12-10');
  });

  it('just after midnight IST, tomorrow is editable again (new day)', () => {
    const now = ist('2026-12-09', '00:10');
    expect(firstEditableDate(now, settings)).toBe('2026-12-10');
    expect(isDateLocked('2026-12-09', now, settings)).toBe(true); // today is always locked
  });

  it('ignores the device time zone: the same instant gives the same answer', () => {
    // 20:05 IST expressed as a US time string is still 14:35 UTC
    const now = new Date('2026-12-08T09:35:00-05:00');
    expect(firstEditableDate(now, settings)).toBe('2026-12-10');
  });

  it('respects a configured cutoff time', () => {
    const custom = { ...settings, order_cutoff_time: '21:30' };
    expect(firstEditableDate(ist('2026-12-08', '21:00'), custom)).toBe('2026-12-09');
    expect(firstEditableDate(ist('2026-12-08', '21:30'), custom)).toBe('2026-12-10');
  });

  it('a tomorrow already frozen in the database stays locked, even if the cutoff moved later', () => {
    const later = { ...settings, order_cutoff_time: '22:00' };
    const at2030 = ist('2026-12-08', '20:30');
    expect(firstEditableDate(at2030, later)).toBe('2026-12-09'); // by the clock alone: still open
    expect(firstEditableDate(at2030, later, { tomorrowLocked: true })).toBe('2026-12-10');
  });
});

describe('describeChangeTiming: what the app tells the customer', () => {
  it('before the cutoff, changes apply from tomorrow', () => {
    const r = describeChangeTiming(ist('2026-12-08', '19:30'), settings);
    expect(r).toMatchObject({ effectiveFrom: '2026-12-09', afterCutoff: false });
    expect(r.message).toBe('This change applies from tomorrow, Wed, 9 Dec.');
  });

  it('after the cutoff, says clearly that changes apply from the day after tomorrow', () => {
    const r = describeChangeTiming(ist('2026-12-08', '20:05'), settings);
    expect(r).toMatchObject({ effectiveFrom: '2026-12-10', afterCutoff: true });
    expect(r.message).toContain('past today\'s 8:00 PM cutoff');
    expect(r.message).toContain('Thu, 10 Dec');
  });
});

describe('rider lockout (7 AM IST)', () => {
  it('lockout instant is 7 AM IST on the delivery date', () => {
    expect(lockoutInstantFor('2026-12-09', settings).toISOString()).toBe('2026-12-09T01:30:00.000Z');
  });

  it('6:59 is before lockout, 7:00 is past it', () => {
    expect(isPastLockout('2026-12-09', ist('2026-12-09', '06:59'), settings)).toBe(false);
    expect(isPastLockout('2026-12-09', ist('2026-12-09', '07:00'), settings)).toBe(true);
  });
});
