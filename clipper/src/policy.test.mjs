import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEligible, wantedCategory, prioritize } from './policy.mjs';

test('kept departments are clipped, unwanted ones skipped', () => {
  assert.equal(wantedCategory({ categories: ['Dairy'] }), true);
  assert.equal(wantedCategory({ categories: ['Beauty'] }), false);
  assert.equal(wantedCategory({ categories: ['Pet Care'] }), false);
});

test('mixed tags: one unwanted department skips the offer', () => {
  assert.equal(wantedCategory({ categories: ['Natural & Organic', 'Pet Care'] }), false);
  assert.equal(wantedCategory({ categories: ['Natural & Organic', 'Snacks'] }), true);
});

test('untagged offers are kept', () => {
  assert.equal(wantedCategory({}), true);
  assert.equal(wantedCategory({ categories: [] }), true);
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
