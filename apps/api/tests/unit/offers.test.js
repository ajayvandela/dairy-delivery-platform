import { describe, it, expect } from 'vitest';
import { canUseOffer, rechargeBonus, introOfferFor, introRemainingDays } from '../../src/domain/offers.js';

const now = new Date('2026-12-08T06:00:00Z');

const bonus100 = {
  id: 'b100', type: 'recharge_bonus', is_active: true, eligibility: 'all',
  min_recharge_paise: 200000, bonus_paise: 10000, per_customer_limit: 1, total_usage_limit: null,
  starts_at: new Date('2026-12-01T00:00:00Z'), ends_at: null, total_uses: 0,
};
const bonus300 = { ...bonus100, id: 'b300', min_recharge_paise: 500000, bonus_paise: 30000, per_customer_limit: 2 };
const intro = {
  id: 'intro', type: 'intro_price', is_active: true, eligibility: 'new_customers',
  intro_days: 7, intro_unit_price_paise: 100, intro_category: 'milk', per_customer_limit: 1,
  total_usage_limit: null, starts_at: new Date('2026-12-01T00:00:00Z'), ends_at: null, total_uses: 0,
};

const ctx = (over = {}) => ({ hasPaidDelivery: false, usesByOffer: {}, ...over });

describe('canUseOffer', () => {
  it('allows a live offer the customer has not used', () => {
    expect(canUseOffer(bonus100, ctx(), now)).toEqual({ ok: true });
  });

  it('blocks a switched-off offer', () => {
    expect(canUseOffer({ ...bonus100, is_active: false }, ctx(), now).reason).toBe('inactive');
  });

  it('blocks before the start date and after the end date', () => {
    expect(canUseOffer({ ...bonus100, starts_at: new Date('2026-12-10T00:00:00Z') }, ctx(), now).reason).toBe('not_started');
    expect(canUseOffer({ ...bonus100, ends_at: new Date('2026-12-08T00:00:00Z') }, ctx(), now).reason).toBe('ended');
  });

  it('enforces the per-customer usage limit', () => {
    expect(canUseOffer(bonus100, ctx({ usesByOffer: { b100: 1 } }), now).reason).toBe('limit_reached');
    expect(canUseOffer(bonus300, ctx({ usesByOffer: { b300: 1 } }), now).ok).toBe(true);
    expect(canUseOffer(bonus300, ctx({ usesByOffer: { b300: 2 } }), now).reason).toBe('limit_reached');
  });

  it('enforces the total usage limit across all customers', () => {
    expect(canUseOffer({ ...bonus100, total_usage_limit: 50, total_uses: 50 }, ctx(), now).reason).toBe('sold_out');
  });

  it('new-customer offers are only for customers with no paid delivery yet', () => {
    expect(canUseOffer(intro, ctx(), now).ok).toBe(true);
    expect(canUseOffer(intro, ctx({ hasPaidDelivery: true }), now).reason).toBe('not_eligible');
  });

  it('existing-customer offers need at least one paid delivery', () => {
    const o = { ...bonus100, eligibility: 'existing_customers' };
    expect(canUseOffer(o, ctx(), now).reason).toBe('not_eligible');
    expect(canUseOffer(o, ctx({ hasPaidDelivery: true }), now).ok).toBe(true);
  });
});

describe('rechargeBonus', () => {
  it('gives nothing below the minimum recharge', () => {
    expect(rechargeBonus([bonus100], 199900, ctx(), now)).toBeNull();
  });

  it('gives ₹100 on a ₹2,000 recharge', () => {
    expect(rechargeBonus([bonus100], 200000, ctx(), now)).toEqual({ offer: bonus100, bonusPaise: 10000 });
  });

  it('picks the biggest bonus the customer qualifies for', () => {
    expect(rechargeBonus([bonus100, bonus300], 500000, ctx(), now).offer.id).toBe('b300');
  });

  it('falls back to another offer when the best one is used up', () => {
    const r = rechargeBonus([bonus100, bonus300], 500000, ctx({ usesByOffer: { b300: 2 } }), now);
    expect(r.offer.id).toBe('b100');
  });

  it('ignores non-recharge offers', () => {
    expect(rechargeBonus([intro], 500000, ctx(), now)).toBeNull();
  });
});

describe('intro offer', () => {
  it('finds the intro offer for a new customer', () => {
    expect(introOfferFor([bonus100, intro], ctx(), now)).toBe(intro);
  });

  it('none for a customer who already had a paid delivery', () => {
    expect(introOfferFor([intro], ctx({ hasPaidDelivery: true }), now)).toBeNull();
  });

  it('counts remaining intro days, never below zero', () => {
    expect(introRemainingDays(intro, 0)).toBe(7);
    expect(introRemainingDays(intro, 5)).toBe(2);
    expect(introRemainingDays(intro, 9)).toBe(0);
  });
});
