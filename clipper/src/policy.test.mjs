import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEligible, wantedCategory, wanted, prioritize, shouldUnclip, isWeeklyDigitalDeal } from './policy.mjs';

test('kept departments are clipped, unwanted ones skipped', () => {
  assert.equal(wantedCategory({ categories: ['Dairy'] }), true);
  assert.equal(wantedCategory({ categories: ['Beauty'] }), false);
  assert.equal(wantedCategory({ categories: ['Pet Care'] }), false);
});

test('mixed tags: one unwanted department skips the offer', () => {
  assert.equal(wantedCategory({ categories: ['Natural & Organic', 'Pet Care'] }), false);
  assert.equal(wantedCategory({ categories: ['Natural & Organic', 'Snacks'], shortDescription: 'Organic Tortilla Chips' }), true);
});

test('untagged offers are kept', () => {
  assert.equal(wantedCategory({}), true);
  assert.equal(wantedCategory({ categories: [] }), true);
});

test('cash back: only cider, regardless of department', () => {
  const cb = (desc, categories = ['Adult Beverage']) => ({ type: 'CASH_BACK', title: '$4.00 Cash Back', requirementDescription: desc, categories });
  assert.equal(wanted(cb('Buy ONE (1) Schilling Cider (6 pack), Get $4.00 cash back.')), true);
  assert.equal(wanted(cb('Buy ONE (1) Angry Orchard CIDER 12pk')), true);
  assert.equal(wanted(cb('Buy ONE (1) Coors Light 12pk, Get $3.00 cash back.')), false);
  assert.equal(wanted(cb('Buy Olay moisturizer', ['Beauty'])), false);
  assert.equal(wanted(cb('Buy ONE (1) Bragg Apple Cider Vinegar (32 fl oz)', ['Natural & Organic'])), false);
});

test('cash back goes first', () => {
  const out = prioritize([
    { id: 1, type: 'STANDARD', categories: ['Dairy'] },
    { id: 2, type: 'CASH_BACK', shortDescription: 'Cider cash back', categories: ['Adult Beverage'] },
  ]);
  assert.deepEqual(out.map((o) => o.id), [2, 1]);
});

test('prioritize drops unwanted departments', () => {
  const out = prioritize([{ id: 1, categories: ['Produce'] }, { id: 2, categories: ['Tobacco'] }]);
  assert.deepEqual(out.map((o) => o.id), [1]);
});

const base = { status: 'unclipped', canBeAddedToCard: true, addedToCard: false, modalities: ['PICKUP', 'IN_STORE', 'DELIVERY'] };

test('in-store, unclipped, clippable → eligible', () => {
  assert.equal(isEligible(base), true);
});

test('delivery/pickup-only offers are skipped', () => {
  assert.equal(isEligible({ ...base, modalities: ['DELIVERY', 'PICKUP'] }), false);
  assert.equal(isEligible({ ...base, modalities: ['DELIVERY'] }), false);
});

test('already clipped or not clippable is skipped', () => {
  assert.equal(isEligible({ ...base, addedToCard: true }), false);
  assert.equal(isEligible({ ...base, canBeAddedToCard: false }), false);
});

test('inactive or malformed offers are skipped', () => {
  assert.equal(isEligible({ ...base, status: 'expired' }), false);
  assert.equal(isEligible({ ...base, modalities: undefined }), false);
});

test('unclip: non-cider cash back on the card only', () => {
  const on = { type: 'CASH_BACK', addedToCard: true, canBeRemoved: true };
  assert.equal(shouldUnclip({ ...on, shortDescription: '$3 back on Coors Light' }), true);
  assert.equal(shouldUnclip({ ...on, shortDescription: 'Schilling Cider $4 back' }), false);
  assert.equal(shouldUnclip({ ...on, canBeRemoved: false, shortDescription: 'Coors' }), false);
  assert.equal(shouldUnclip({ ...on, addedToCard: false, shortDescription: 'Coors' }), false);
  assert.equal(shouldUnclip({ type: 'STANDARD', addedToCard: true, canBeRemoved: true, categories: ['Pet Care'], shortDescription: 'Fancy Feast' }), true);
  assert.equal(shouldUnclip({ type: 'STANDARD', addedToCard: true, canBeRemoved: true, categories: ['Dairy'], shortDescription: 'Yoplait' }), false);
});

test('weekly digital deals: always wanted, ordered after cash back', () => {
  const wdd = { id: 3, type: 'STANDARD', categories: ['Health'], specialSavings: [{ name: 'WDD', displayName: 'Weekly Digital Deal' }] };
  assert.equal(isWeeklyDigitalDeal(wdd), true);
  assert.equal(wanted(wdd), true); // Health is cut, but WDD wins
  const out = prioritize([
    { id: 1, type: 'STANDARD', categories: ['Dairy'] },
    wdd,
    { id: 2, type: 'CASH_BACK', shortDescription: 'Cider cash back' },
  ]);
  assert.deepEqual(out.map((o) => o.id), [2, 3, 1]);
});

test('snacks: chips only', () => {
  const snack = (d, extra = []) => ({ type: 'STANDARD', categories: ['Snacks', ...extra], shortDescription: d });
  assert.equal(wanted(snack('Save $1.00 on Siete Tortilla or Potato Chips')), true);
  assert.equal(wanted(snack('Save $1.00 on The Good Crisp Chips')), true);
  assert.equal(wanted(snack('Save $1.00 on Pringles Crisps')), true);
  assert.equal(wanted(snack('Save $2.00 on Slim Jim')), false);
  assert.equal(wanted(snack('Save $1.00 on Toll House Chocolate Chips', ['Baking Goods'])), false);
  assert.equal(wanted(snack('Save $1.00 on Newman\'s Own Salsa', ['Condiment & Sauces'])), true);
  assert.equal(wanted(snack('Save $2.00 on Bubbies Pickles or Sauerkraut', ['Condiment & Sauces'])), true);
  assert.equal(wanted(snack('Save $1.00 on Dove Bars or Dove Minis', ['Frozen'])), true);
  assert.equal(wanted(snack('Save $1.00 on Kroger Beef Jerky')), false);
});

test('health: tylenol, cold/flu, advil/ibuprofen, miralax only', () => {
  const h = (d) => wanted({ type: 'STANDARD', categories: ['Health'], shortDescription: d });
  for (const d of ['Tylenol Extra Strength Caplets', 'Tylenol Cold Flu', 'Kroger Day/Nite Severe Cold/Flu Softgels', 'Mucinex', 'Sudafed', 'Advil Liqui Gels', 'Kroger Ibuprofen Tablets', 'Miralax 30 Dose'])
    assert.equal(h(d), true, d);
  for (const d of ['Dulcolax', 'Claritin', 'Aleve', 'Larabar Bars', 'Biofreeze', 'FlowFlex Combo COVID/Flu/RSV test']) assert.equal(h(d), false, d);
});

test('cleaning: tide, cottonelle, paper towels, cascade only', () => {
  const c = (d) => wanted({ type: 'STANDARD', categories: ['Cleaning Products'], shortDescription: d });
  for (const d of ['Tide or Gain', 'Cottonelle Bath Tissue', 'Bounty Paper Towel', 'Sparkle Paper Towels', 'Cascade Action Pacs']) assert.equal(c(d), true, d);
  for (const d of ['Charmin Bath Tissue', 'Persil Liquid Detergent', 'Finish Dishwasher Detergent Pods', 'Mr Clean Magic Eraser']) assert.equal(c(d), false, d);
});

test('beverages and candy are never clipped, even as weekly deals', () => {
  const wdd = [{ name: 'WDD' }];
  assert.equal(wanted({ type: 'STANDARD', categories: ['Beverages'], shortDescription: "$6.99 Peet's Coffee", specialSavings: wdd }), false);
  assert.equal(wanted({ type: 'STANDARD', categories: ['Candy'], shortDescription: '$3.79 Nerds', specialSavings: wdd }), false);
  assert.equal(wanted({ type: 'STANDARD', categories: ['Personal Care'], shortDescription: '$3.99 Colgate', specialSavings: wdd }), true);
});

test('general: Big Mozz, Amylu, points only', () => {
  const g = (d) => wanted({ type: 'STANDARD', categories: ['General'], shortDescription: d });
  for (const d of ['Save $2.00 on Big Mozz', 'Save $1.50 on Amylu Foods', 'FRI ONLY 4X Points on Purchases']) assert.equal(g(d), true, d);
  for (const d of ['Save $1.00 on Lysol', 'Save $1.00 on BIC Flex', 'Save $10.00 on Sunbeam', 'Save an extra 15% off Home and 20% off Apparel', 'Save $5.00 on Osteo Bi-Flex']) assert.equal(g(d), false, d);
});

test('always Groundwork coffee; never Secret or Dove (but Dove ice cream bars ok)', () => {
  const wdd = [{ name: 'WDD' }];
  assert.equal(wanted({ type: 'STANDARD', categories: ['Beverages'], shortDescription: 'Save $2.00 on Groundwork Coffee' }), true);
  assert.equal(wanted({ type: 'STANDARD', categories: ['Personal Care'], shortDescription: '$5.99 Secret Outlast', specialSavings: wdd }), false);
  assert.equal(wanted({ type: 'STANDARD', categories: ['Personal Care'], shortDescription: '$3.99 Degree or Dove', specialSavings: wdd }), false);
  assert.equal(wanted({ type: 'STANDARD', categories: ['Snacks', 'Frozen'], brand: 'Dove', shortDescription: 'Save $1.00 on Dove Bars or Dove Minis' }), true);
});
