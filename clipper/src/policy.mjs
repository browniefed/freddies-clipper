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

/** Cash back is only clipped when its text matches one of these. */
export const CASH_BACK_MATCH = [/\bcider\b(?!\s+vinegar)/i]; // hard cider, not apple cider vinegar

const offerText = (o) =>
  [o.shortDescription, o.title, o.brand, o.requirementDescription, o.longDescription].filter(Boolean).join(' ');

/** Cash back: keyword match only (department filter doesn't apply). Coupons: department filter. */
export function wanted(offer) {
  if (offer.type === 'CASH_BACK') {
    const text = offerText(offer);
    return CASH_BACK_MATCH.some((re) => re.test(text));
  }
  return wantedCategory(offer);
}

/**
 * Pick and order offers. The card holds ~250 coupons + cash back combined
 * (422 TooManyCouponsOnCard past that), so what comes first is what lands on the card.
 * Order: wanted cash back first, then the site's own relevance order.
 */
export function prioritize(offers) {
  const keep = offers.filter(wanted);
  return [...keep.filter((o) => o.type === 'CASH_BACK'), ...keep.filter((o) => o.type !== 'CASH_BACK')];
}
