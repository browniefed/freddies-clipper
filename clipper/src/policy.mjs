// Which offers get clipped, and in what order.

/** Hard rules: only offers you can actually clip and use in the store. */
export function isEligible(offer) {
  return (
    // The API reports clippable offers as 'unclipped' and already-clipped ones as 'active'.
    (offer.status === 'unclipped' || offer.status === 'active') &&
    offer.canBeAddedToCard === true &&
    offer.addedToCard !== true &&
    Array.isArray(offer.modalities) &&
    offer.modalities.includes('IN_STORE')
  );
}

/** Only clip offers in these departments (names exactly as fredmeyer.com uses them). */
export const KEEP_CATEGORIES = new Set([
  'Adult Beverage',
  'Baby',
  'Bakery',
  'Baking Goods',
  'Beverages',
  'Breakfast',
  'Canned & Packaged',
  'Cleaning Products',
  'Condiment & Sauces',
  'Dairy',
  'Deli',
  'Frozen',
  'General',
  'Health',
  'International',
  'Kitchen',
  'Meat & Seafood',
  'Natural & Organic',
  'Pasta',
  'Produce',
  'Snacks',
]);

/**
 * An offer qualifies only if *every* department it's tagged with is on the keep list,
 * so e.g. ["Natural & Organic", "Pet Care"] is skipped. Untagged offers are kept.
 */
export function wantedCategory(offer) {
  const cats = offer.categories ?? [];
  return cats.every((c) => KEEP_CATEGORIES.has(c));
}

/**
 * Decide the clipping order (and optionally drop some) for eligible offers.
 *
 * Why it matters: Kroger stores cap how many digital coupons a card can hold at once
 * (historically ~250), and you already have some clipped. You have ~700 eligible, so
 * whatever comes first in this list is what actually lands on your card.
 *
 * Useful fields on each offer:
 *   type            'STANDARD' | 'CASH_BACK'
 *   value           dollar value (may be 0 for % off offers)
 *   expirationDate  ISO string
 *   categories      e.g. ['Beverages', 'Natural & Organic']
 *   brand, title, shortDescription
 *   specialSavings  e.g. [{ name: '5XEVENT' }, { name: 'Expiring Soon' }]
 *   popularitySortRank / relativePopularityScore
 *
 * @param {object[]} offers  eligible offers (coupons + cash back, already in-store only)
 * @returns {object[]}       the offers to clip, first = most important
 */
export function prioritize(offers) {
  // TODO(you): choose the order. Some options:
  //   - cash back first (it's real money back, not just a discount)
  //   - highest `value` first
  //   - soonest `expirationDate` first (use it or lose it)
  //   - skip categories you never buy (baby, pet, alcohol...)
  // Default for now: keep the site's own relevance order.
  return offers.filter(wantedCategory);
}
