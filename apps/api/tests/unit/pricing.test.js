import { describe, it, expect } from 'vitest';
import { buildOrderLines } from '../../src/domain/pricing.js';

const products = {
  milk: { id: 'milk', name: 'Cow Milk', unit_label: '500 ml', category: 'milk', price_paise: 3000, is_active: true },
  curd: { id: 'curd', name: 'Curd', unit_label: '400 g', category: 'curd', price_paise: 4000, is_active: true },
  ghee: { id: 'ghee', name: 'Ghee', unit_label: '500 ml', category: 'ghee', price_paise: 35000, is_active: false },
};

const sub = (over) => ({
  id: 's1',
  product_id: 'milk',
  quantity: 2,
  frequency: 'daily',
  weekdays: null,
  start_date: '2026-12-01',
  end_date: null,
  status: 'active',
  ...over,
});

const date = '2026-12-09';

describe('buildOrderLines', () => {
  it('prices subscription lines at the current product price', () => {
    const r = buildOrderLines({ subscriptions: [sub()], changes: [], addons: [], productsById: products, date });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ product_id: 'milk', source: 'subscription', quantity: 2, unit_price_paise: 3000, discount_paise: 0, line_total_paise: 6000 });
    expect(r).toMatchObject({ total_paise: 6000, discount_paise: 0, payable_paise: 6000 });
  });

  it('adds one-time add-ons for that date at full price', () => {
    const addons = [{ id: 'a1', product_id: 'curd', quantity: 1, delivery_date: date, status: 'active' }];
    const r = buildOrderLines({ subscriptions: [sub()], changes: [], addons, productsById: products, date });
    expect(r.payable_paise).toBe(6000 + 4000);
    expect(r.lines.find((l) => l.source === 'addon')).toMatchObject({ addon_id: 'a1', line_total_paise: 4000 });
  });

  it('ignores add-ons for other dates and cancelled add-ons', () => {
    const addons = [
      { id: 'a1', product_id: 'curd', quantity: 1, delivery_date: '2026-12-10', status: 'active' },
      { id: 'a2', product_id: 'curd', quantity: 1, delivery_date: date, status: 'cancelled' },
    ];
    const r = buildOrderLines({ subscriptions: [], changes: [], addons, productsById: products, date });
    expect(r.lines).toHaveLength(0);
  });

  it('skips subscriptions that do not deliver on that date', () => {
    const r = buildOrderLines({ subscriptions: [sub({ frequency: 'alternate_days' })], changes: [], addons: [], productsById: products, date: '2026-12-02' });
    expect(r.lines).toHaveLength(0);
  });

  it('skips inactive products', () => {
    const r = buildOrderLines({ subscriptions: [sub({ product_id: 'ghee' })], changes: [], addons: [], productsById: products, date });
    expect(r.lines).toHaveLength(0);
  });

  it('applies a scheduled quantity change', () => {
    const changes = [{ subscription_id: 's1', effective_from: date, quantity: 4 }];
    const r = buildOrderLines({ subscriptions: [sub()], changes, addons: [], productsById: products, date });
    expect(r.lines[0].quantity).toBe(4);
    expect(r.payable_paise).toBe(12000);
  });

  it('intro offer: milk at ₹1 per unit while intro days remain, discount shown', () => {
    const intro = { offerId: 'o1', unitPricePaise: 100, category: 'milk', remainingDays: 3 };
    const addons = [{ id: 'a1', product_id: 'curd', quantity: 1, delivery_date: date, status: 'active' }];
    const r = buildOrderLines({ subscriptions: [sub()], changes: [], addons, productsById: products, date, intro });
    const milk = r.lines.find((l) => l.product_id === 'milk');
    expect(milk).toMatchObject({ unit_price_paise: 3000, discount_paise: 5800, line_total_paise: 200, offer_id: 'o1' });
    // curd is not in the offer category: full price
    expect(r.lines.find((l) => l.product_id === 'curd').discount_paise).toBe(0);
    expect(r).toMatchObject({ total_paise: 10000, discount_paise: 5800, payable_paise: 4200, intro_applied: true });
  });

  it('intro offer: no discount once intro days are used up', () => {
    const intro = { offerId: 'o1', unitPricePaise: 100, category: 'milk', remainingDays: 0 };
    const r = buildOrderLines({ subscriptions: [sub()], changes: [], addons: [], productsById: products, date, intro });
    expect(r).toMatchObject({ discount_paise: 0, payable_paise: 6000, intro_applied: false });
  });
});
