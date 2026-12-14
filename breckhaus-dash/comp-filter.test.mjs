import test from 'node:test';
import assert from 'node:assert/strict';
import { compHardExclude, compClosenessScore, rankComps, COMP_LIMIT } from './compute.js';

test('a cabin and a four-bedroom house both stay eligible', () => {
  assert.deepEqual(compHardExclude({
    beds: 3, baths: 3, sqft: 2100, area: 'Blue River', home_type: 'Entire cabin',
  }), []);
  assert.deepEqual(compHardExclude({
    beds: 4, baths: 3, sqft: null, area: 'Blue River', home_type: 'Single-family home',
  }), []);
  assert.equal(COMP_LIMIT, 10);
});

test('townhouses, duplexes, and other bedroom counts are out', () => {
  assert.ok(compHardExclude({
    beds: 3, baths: 3, area: 'Blue River', home_type: 'Entire townhouse',
  }).some((r) => /not a single-family home/.test(r)));
  assert.ok(compHardExclude({
    beds: 3, baths: 3, area: 'Blue River', home_type: 'Entire home', name: 'duplex',
  }).length === 0);
  assert.ok(compHardExclude({
    beds: 3, baths: 3, area: 'Blue River', home_type: 'Part of a duplex',
  }).some((r) => /not a single-family home/.test(r)));
  assert.ok(compHardExclude({
    beds: 2, baths: 3, area: 'Blue River', home_type: 'Entire cabin',
  }).some((r) => /2 bedrooms/.test(r)));
});

test('closeness prefers a published size near 2,700 in Blue River, and a cabin is not penalized for the word cabin', () => {
  const near = compClosenessScore({ beds: 3, baths: 3, sqft: 2395, area: 'Blue River', home_type: 'Entire home' });
  const cabin = compClosenessScore({ beds: 3, baths: 3, sqft: 2200, area: 'Blue River', home_type: 'Entire cabin' });
  const unknown = compClosenessScore({ beds: 4, baths: 3, sqft: null, area: 'Blue River', home_type: 'Single-family home' });
  const far = compClosenessScore({ beds: 3, baths: 3, sqft: 1700, area: 'Blue River', home_type: 'Entire cabin' });
  const otherTown = compClosenessScore({ beds: 4, baths: 3, sqft: 3000, area: 'Breckenridge', home_type: 'Entire cabin' });
  assert.ok(near < cabin);
  assert.ok(cabin < unknown);
  assert.ok(unknown < far);
  assert.ok(unknown < otherTown);
});

test('the ranked list keeps the ten closest and does not drop a closer three-bedroom home for a four-bedroom home', () => {
  const rows = [
    { name: 'Far cabin', beds: 3, baths: 3, sqft: 1700, area: 'Blue River', home_type: 'Entire cabin' },
    { name: 'Townhouse', beds: 3, baths: 3, sqft: 2700, area: 'Blue River', home_type: 'Entire townhouse' },
    { name: 'Close three bedroom', beds: 3, baths: 3, sqft: 2600, area: 'Bracken Ridge', home_type: 'Entire home' },
    { name: 'Four bedroom', beds: 4, baths: 3, sqft: 2500, area: 'Blue River', home_type: 'Single-family home' },
  ];
  const top = rankComps(rows);
  assert.deepEqual(top.map((r) => r.name), ['Close three bedroom', 'Four bedroom', 'Far cabin']);
});
