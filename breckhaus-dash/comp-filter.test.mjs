import test from 'node:test';
import assert from 'node:assert/strict';
import { compFitReasons, COMP_LIMIT } from './compute.js';

test('a 3-bedroom 3-bath single-family home near 2,700 square feet in Blue River fits', () => {
  assert.deepEqual(compFitReasons({
    beds: 3, baths: 3, sqft: 2700, area: 'Blue River', home_type: 'Single-family home',
  }), []);
  assert.equal(COMP_LIMIT, 10);
});

test('Bracken Ridge is accepted and a missing neighborhood is named', () => {
  assert.deepEqual(compFitReasons({
    beds: 3, baths: 3, sqft: 2650, area: 'Bracken Ridge', home_type: 'single family',
  }), []);
  assert.deepEqual(compFitReasons({
    beds: 3, baths: 3, sqft: 2700, area: '', home_type: 'Single-family home',
  }), ['neighborhood is missing']);
});

test('townhouses, other bathroom counts, and unverified size or type stay off the list', () => {
  assert.ok(compFitReasons({
    beds: 3, baths: 3, sqft: 2700, area: 'Blue River', home_type: 'Entire townhouse',
  }).some((r) => /not a single-family home/.test(r)));
  assert.ok(compFitReasons({
    beds: 3, baths: 3.5, sqft: 2700, area: 'Blue River', home_type: 'Single-family home',
  }).some((r) => /3.5 bathrooms/.test(r)));
  assert.ok(compFitReasons({
    beds: 3, baths: 2, sqft: 2700, area: 'Blue River', home_type: 'Single-family home',
  }).some((r) => /2 bathrooms/.test(r)));
  assert.ok(compFitReasons({
    beds: 3, baths: 3, sqft: null, area: 'Blue River', home_type: 'Single-family home',
  }).some((r) => /square footage is not in the listing/.test(r)));
  assert.ok(compFitReasons({
    beds: 3, baths: 3, sqft: 2000, area: 'Blue River', home_type: 'Single-family home',
  }).some((r) => /2,000 square feet/.test(r)));
  assert.ok(compFitReasons({
    beds: 3, baths: 3, sqft: 2700, area: 'Blue River', home_type: 'Entire cabin',
  }).some((r) => /not labeled single-family/.test(r)));
  assert.ok(compFitReasons({
    beds: 3, baths: 3, sqft: 2700, area: 'Peak 8, Breckenridge', home_type: 'Single-family home',
  }).some((r) => /Peak 8/.test(r)));
});
