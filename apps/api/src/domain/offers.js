// Offer rules. The server is the only place these run; the app only displays results.
//
// customerCtx: { hasPaidDelivery: boolean, usesByOffer: { [offerId]: number } }
// offer.total_uses: redemptions across all customers (loaded by the service).

export function canUseOffer(offer, customerCtx, now) {
  if (!offer.is_active) return { ok: false, reason: 'inactive' };
  if (offer.starts_at && now < new Date(offer.starts_at)) return { ok: false, reason: 'not_started' };
  if (offer.ends_at && now >= new Date(offer.ends_at)) return { ok: false, reason: 'ended' };

  if (offer.eligibility === 'new_customers' && customerCtx.hasPaidDelivery) return { ok: false, reason: 'not_eligible' };
  if (offer.eligibility === 'existing_customers' && !customerCtx.hasPaidDelivery) return { ok: false, reason: 'not_eligible' };

  const used = customerCtx.usesByOffer[offer.id] || 0;
  if (used >= offer.per_customer_limit) return { ok: false, reason: 'limit_reached' };

  if (offer.total_usage_limit != null && (offer.total_uses || 0) >= offer.total_usage_limit) {
    return { ok: false, reason: 'sold_out' };
  }

  return { ok: true };
}

// The biggest recharge bonus this customer can get for this amount, or null.
export function rechargeBonus(offers, amountPaise, customerCtx, now) {
  let best = null;
  for (const offer of offers) {
    if (offer.type !== 'recharge_bonus') continue;
    if (amountPaise < Number(offer.min_recharge_paise)) continue;
    if (!canUseOffer(offer, customerCtx, now).ok) continue;
    const bonusPaise = Number(offer.bonus_paise);
    if (!best || bonusPaise > best.bonusPaise) best = { offer, bonusPaise };
  }
  return best;
}

// The intro-price offer a customer can still join, or null.
export function introOfferFor(offers, customerCtx, now) {
  return offers.find((o) => o.type === 'intro_price' && canUseOffer(o, customerCtx, now).ok) || null;
}

export function introRemainingDays(offer, daysUsed) {
  return Math.max(0, offer.intro_days - daysUsed);
}
