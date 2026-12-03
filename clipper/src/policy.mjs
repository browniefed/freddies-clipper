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

/**
 * Departments to clip (names exactly as fredmeyer.com uses them), each with a rule:
 *   'all'            clip everything in the department
 *   { only: [re…] }  clip only offers whose text matches one of these
 *   { skip: [re…] }  clip everything except offers matching one of these
 * Departments not listed are never clipped.
 */
export const DEPARTMENT_RULES = {
  'Adult Beverage': 'all',
  'Baking Goods': 'all',
  'Breakfast': 'all',
  'Cleaning Products': {
    only: [/\btide\b/i, /\bcottonelle\b/i, /paper towels?/i, /\b(bounty|sparkle|brawny)\b/i, /\bcascade\b/i],
  },
  'Canned & Packaged': 'all',
  'Condiment & Sauces': 'all',
  'Dairy': 'all',
  'Frozen': 'all',
  'General': { only: [/\bbig mozz\b/i, /\bamylu\b/i, /\bpoints\b/i] }, // frozen apps + fuel points
  'Health': {
    only: [
      /\btylenol\b/i,
      /\bcold\b|\bflu\b|day\/?nite|dayquil|nyquil/i,
      /\b(mucinex|delsym|sudafed|alka.?seltzer plus)\b/i,
      /\badvil\b|\bibuprofen\b/i,
      /\bmiralax\b/i,
    ],
    skip: [/\btests?\b|test kit/i], // COVID/flu tests aren't cold medicine
  },
  'International': 'all',
  'Kitchen': 'all',
  'Meat & Seafood': 'all',
  'Natural & Organic': 'all',
  'Pasta': 'all',
  'Produce': 'all',
  'Snacks': {
    only: [
      /(?<!chocolate )chips?\b/i, // potato/tortilla chips, Popchips — not chocolate chips
      /\bcrisps?\b/i,
      /\b(pringles|frito|lay'?s|doritos|tostitos|ruffles|cheetos|sun ?chips|kettle brand)\b/i,
      /\bsalsa\b/i,
      /\bpickles?\b/i,
      /\bice cream\b/i,
      /\bdove (bars|minis)\b/i, // Dove ice cream bars
    ],
  },
};

const offerText = (o) =>
  [o.shortDescription, o.title, o.brand, o.requirementDescription, o.longDescription].filter(Boolean).join(' ');

// Department rules match the product name only (fine print often name-drops other products).
const productText = (o) => [o.shortDescription, o.title, o.brand].filter(Boolean).join(' ');

function passesRule(rule, text) {
  if (rule === 'all') return true;
  if (!rule) return false;
  if (rule.only && !rule.only.some((re) => re.test(text))) return false;
  if (rule.skip && rule.skip.some((re) => re.test(text))) return false;
  return true;
}

/**
 * An offer qualifies only if *every* department it's tagged with passes its rule,
 * so ["Natural & Organic", "Pet Care"] is skipped (Pet Care isn't listed) and
 * ["Snacks", "Condiment & Sauces"] salsa is skipped (Snacks is chips-only). Untagged offers are kept.
 */
export function wantedCategory(offer) {
  const text = productText(offer);
  return (offer.categories ?? []).every((c) => passesRule(DEPARTMENT_RULES[c], text));
}

/** Cash back is only clipped when its text matches one of these. */
export const CASH_BACK_MATCH = [/\bcider\b(?!\s+vinegar)/i]; // hard cider, not apple cider vinegar

/** Weekly Digital Deals (tagged WDD) are always worth a slot, whatever the department. */
export function isWeeklyDigitalDeal(offer) {
  return (offer.specialSavings ?? []).some((s) => s.name === 'WDD' || /weekly digital deal/i.test(s.displayName ?? ''));
}

/** Always clip these, whatever the department (e.g. the one coffee we drink). */
export const ALWAYS_PRODUCTS = [/\bground ?works?\b/i];

/** Never clip these brands/products, not even weekly digital deals. */
export const NEVER_PRODUCTS = [
  /\bsecret\b/i,
  /\bdove\b(?!\s+(bars|minis))/i, // Dove soap/deodorant — but keep Dove ice cream bars
];

/** Never clip anything tagged with these, not even weekly digital deals. */
export const NEVER_DEPARTMENTS = new Set(['Beverages', 'Candy']);

/** Cash back: keyword match only. Weekly digital deals: always (unless NEVER). Others: department rules. */
export function wanted(offer) {
  if (offer.type === 'CASH_BACK') {
    const text = offerText(offer);
    return CASH_BACK_MATCH.some((re) => re.test(text));
  }
  const name = productText(offer);
  if (ALWAYS_PRODUCTS.some((re) => re.test(name))) return true;
  // Description only: brand fields are bare ("Dove") and can't tell soap from ice cream.
  const desc = offer.shortDescription || offer.title || '';
  if (NEVER_PRODUCTS.some((re) => re.test(desc))) return false;
  if ((offer.categories ?? []).some((c) => NEVER_DEPARTMENTS.has(c))) return false;
  return isWeeklyDigitalDeal(offer) || wantedCategory(offer);
}

/**
 * Pick and order offers. The card holds ~250 coupons + cash back combined
 * (422 TooManyCouponsOnCard past that), so what comes first is what lands on the card.
 * Order: cider cash back, then weekly digital deals, then everything else (site relevance order).
 */
export function prioritize(offers) {
  const rank = (o) => (o.type === 'CASH_BACK' ? 0 : isWeeklyDigitalDeal(o) ? 1 : 2);
  return offers.filter(wanted).sort((a, b) => rank(a) - rank(b)); // stable sort keeps site order within a rank
}

/** Already on the card but unwanted → remove to free space (coupons and cash back). */
export function shouldUnclip(offer) {
  return offer.addedToCard === true && offer.canBeRemoved !== false && !wanted(offer);
}
