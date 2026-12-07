// Builds the priced lines for one customer's delivery on one date.
// All money is in integer paise (₹1 = 100 paise).
import { deliversOn, quantityOn } from './schedule.js';

// intro (optional): { offerId, unitPricePaise, category, remainingDays }
//   While remainingDays > 0, subscription lines in that product category are charged
//   at the intro unit price, and the difference is recorded as a discount.
export function buildOrderLines({ subscriptions, changes, addons, productsById, date, intro = null }) {
  const lines = [];
  const introActive = Boolean(intro && intro.remainingDays > 0);
  let introApplied = false;

  for (const sub of subscriptions) {
    if (!deliversOn(sub, date)) continue;
    const product = productsById[sub.product_id];
    if (!product || !product.is_active) continue;

    const quantity = quantityOn(sub, changes, date);
    const unitPrice = product.price_paise;
    let discount = 0;
    let offerId = null;

    if (introActive && product.category === intro.category) {
      discount = Math.max(0, (unitPrice - intro.unitPricePaise) * quantity);
      offerId = intro.offerId;
      introApplied = true;
    }

    lines.push({
      product_id: product.id,
      source: 'subscription',
      subscription_id: sub.id,
      addon_id: null,
      offer_id: offerId,
      quantity,
      unit_price_paise: unitPrice,
      discount_paise: discount,
      line_total_paise: unitPrice * quantity - discount,
    });
  }

  for (const addon of addons) {
    if (addon.status !== 'active' || String(addon.delivery_date).slice(0, 10) !== date) continue;
    const product = productsById[addon.product_id];
    if (!product || !product.is_active) continue;

    lines.push({
      product_id: product.id,
      source: 'addon',
      subscription_id: null,
      addon_id: addon.id,
      offer_id: null,
      quantity: addon.quantity,
      unit_price_paise: product.price_paise,
      discount_paise: 0,
      line_total_paise: product.price_paise * addon.quantity,
    });
  }

  const total = lines.reduce((sum, l) => sum + l.unit_price_paise * l.quantity, 0);
  const discount = lines.reduce((sum, l) => sum + l.discount_paise, 0);

  return {
    lines,
    total_paise: total,
    discount_paise: discount,
    payable_paise: total - discount,
    intro_applied: introApplied,
  };
}
