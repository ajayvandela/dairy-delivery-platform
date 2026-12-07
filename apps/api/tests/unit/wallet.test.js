import { describe, it, expect } from 'vitest';
import { applyEntry, daysCovered } from '../../src/domain/wallet.js';

describe('applyEntry: the rules for one wallet ledger entry', () => {
  it('a delivery charge deducts the amount', () => {
    expect(applyEntry(10000, { type: 'delivery_charge', amountPaise: -6000 })).toBe(4000);
  });

  it('a recharge or bonus adds the amount', () => {
    expect(applyEntry(4000, { type: 'recharge', amountPaise: 200000 })).toBe(204000);
    expect(applyEntry(4000, { type: 'offer_bonus', amountPaise: 10000 })).toBe(14000);
  });

  it('rejects a charge given as a positive number (sign mistakes must fail loudly)', () => {
    expect(() => applyEntry(10000, { type: 'delivery_charge', amountPaise: 6000 })).toThrow();
  });

  it('rejects a credit given as a negative number', () => {
    expect(() => applyEntry(10000, { type: 'recharge', amountPaise: -500 })).toThrow();
  });

  it('rejects zero and non-integer amounts', () => {
    expect(() => applyEntry(10000, { type: 'recharge', amountPaise: 0 })).toThrow();
    expect(() => applyEntry(10000, { type: 'recharge', amountPaise: 10.5 })).toThrow();
  });

  it('an admin adjustment needs a reason', () => {
    expect(() => applyEntry(0, { type: 'admin_credit', amountPaise: 500 })).toThrow(/reason/);
    expect(applyEntry(0, { type: 'admin_credit', amountPaise: 500, reason: 'Goodwill' })).toBe(500);
    expect(applyEntry(500, { type: 'admin_debit', amountPaise: -500, reason: 'Correction' })).toBe(0);
  });

  it('a delivery charge may take the balance negative (edge case: admin debit after lock)', () => {
    expect(applyEntry(1000, { type: 'delivery_charge', amountPaise: -6000 })).toBe(-5000);
  });
});

describe('daysCovered: how many upcoming delivery days the balance pays for', () => {
  it('counts whole delivery days the balance covers, in order', () => {
    // three upcoming delivery days costing ₹60, ₹60, ₹100
    expect(daysCovered(12000, [6000, 6000, 10000])).toBe(2);
    expect(daysCovered(11999, [6000, 6000, 10000])).toBe(1);
    expect(daysCovered(0, [6000])).toBe(0);
  });

  it('caps at the number of days given when the balance covers them all', () => {
    expect(daysCovered(1000000, [6000, 6000])).toBe(2);
  });
});
