// Offers for the admin: create, edit, schedule (start / end dates), switch off, and usage.
// The rules that decide who gets an offer live in domain/offers.js and run on every use, so an
// edit here (a new limit, an end date, switching it off) applies from the next use onwards.
import { query } from '../../db.js';
import { badRequest, conflict, notFound } from '../../errors.js';

// Offer types the app actually applies. (The schema also allows prepaid_free_days, which
// this version does not build; see the README.)
export const OFFER_TYPES = ['intro_price', 'recharge_bonus'];

export function offerStatus(offer, now = new Date()) {
  if (!offer.is_active) return 'off';
  if (now < new Date(offer.starts_at)) return 'scheduled';
  if (offer.ends_at && now >= new Date(offer.ends_at)) return 'ended';
  return 'live';
}

export async function listOffers(now = new Date()) {
  const offers = (await query(
    `SELECT o.*,
            (SELECT count(DISTINCT r.customer_id)::int FROM offer_redemptions r WHERE r.offer_id = o.id) AS customers_used,
            (SELECT count(*)::int FROM offer_redemptions r WHERE r.offer_id = o.id) AS uses,
            -- Money actually given: ₹1-price discounts on delivered orders, or bonus credit posted.
            CASE o.type
              WHEN 'intro_price' THEN (SELECT coalesce(sum(i.discount_paise), 0)::bigint
                                         FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id
                                        WHERE i.offer_id = o.id AND d.status = 'delivered')
              ELSE (SELECT coalesce(sum(w.amount_paise), 0)::bigint
                      FROM wallet_transactions w WHERE w.offer_id = o.id AND w.type = 'offer_bonus')
            END AS discount_given_paise
       FROM offers o
      ORDER BY o.created_at DESC`,
  )).rows;
  return offers.map((o) => ({ ...o, status: offerStatus(o, now) }));
}

const COMMON = ['name', 'description', 'code', 'eligibility', 'per_customer_limit', 'total_usage_limit', 'starts_at', 'ends_at', 'is_active'];
const BY_TYPE = {
  intro_price: ['intro_days', 'intro_unit_price_paise', 'intro_category'],
  recharge_bonus: ['min_recharge_paise', 'bonus_paise'],
};

function checkDates(startsAt, endsAt) {
  if (endsAt && new Date(endsAt) <= new Date(startsAt)) throw badRequest('The end date must be after the start date');
}

function dbError(err) {
  if (err.code === '23505') return conflict('duplicate_code', 'Another offer already uses this code');
  if (err.code === '23514') return badRequest('These offer values are not valid together');
  return err;
}

export async function createOffer(input, adminId) {
  if (!OFFER_TYPES.includes(input.type)) throw badRequest('Unknown offer type');
  checkDates(input.starts_at ?? new Date().toISOString(), input.ends_at);
  const cols = ['type', ...COMMON, ...BY_TYPE[input.type]].filter((c) => input[c] !== undefined);
  try {
    const { rows } = await query(
      `INSERT INTO offers (${cols.join(', ')}, created_by)
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING *`,
      [...cols.map((c) => input[c]), adminId],
    );
    return { ...rows[0], status: offerStatus(rows[0]) };
  } catch (err) {
    throw dbError(err);
  }
}

// The type can't change (its uses were counted under it); everything else can.
export async function updateOffer(id, input) {
  const offer = (await query('SELECT * FROM offers WHERE id = $1', [id])).rows[0];
  if (!offer) throw notFound('Offer not found');
  if (input.type && input.type !== offer.type) throw badRequest("An offer's type can't be changed; create a new offer");

  const cols = [...COMMON, ...(BY_TYPE[offer.type] || [])].filter((c) => input[c] !== undefined);
  checkDates(input.starts_at ?? offer.starts_at, input.ends_at !== undefined ? input.ends_at : offer.ends_at);
  if (cols.length === 0) return { ...offer, status: offerStatus(offer) };
  try {
    const { rows } = await query(
      `UPDATE offers SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...cols.map((c) => input[c])],
    );
    return { ...rows[0], status: offerStatus(rows[0]) };
  } catch (err) {
    throw dbError(err);
  }
}
