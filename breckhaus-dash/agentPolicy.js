// One weekly play on top of the surgical night plan.
// The night plan keeps the rates. This file only names the play, ties it to a
// strategy that already works in another industry, and reads the booking score
// the nightly sync already writes. It never prices a night on its own.

export const MOVES = [
  { id: 'hold_firm', name: 'Hold Firm', specPct: 0 },
  { id: 'powder_surge', name: 'Powder Surge', specPct: 12 },
  { id: 'scarcity_surge', name: 'Scarcity Surge', specPct: 20 },
  { id: 'tactical_fill', name: 'Tactical Fill', specPct: -10 },
  { id: 'gap_bridge', name: 'Gap Bridge', specPct: -15 },
  { id: 'direct_flash', name: 'Direct Flash Drop', specPct: -8 },
];

const CARRY = {
  hold_firm: {
    from: 'Airlines',
    idea: 'Hold the fare when the cabin is already filling',
    how: 'Keep the current rate on nights the plan is not asking to move, and let them sell.',
  },
  powder_surge: {
    from: 'Retail',
    idea: 'Raise the price when the forecast is the product',
    how: 'A store raises umbrellas when rain is in the forecast. Here the product is snow, so the raise stays on the nights the forecast covers.',
  },
  scarcity_surge: {
    from: 'Live events',
    idea: 'Price the scarce seat, not the empty week',
    how: 'A theater holds the Saturday price while Tuesday stays cheap. The raise stays on the scarce weekend nights.',
  },
  tactical_fill: {
    from: 'Hotels',
    idea: 'A shoulder-night fence, not a house-wide sale',
    how: 'Hotels cut Tuesday without touching Friday. The trim stays on the quiet open nights, above the floor.',
  },
  gap_bridge: {
    from: 'Airlines',
    idea: 'Fill the seat between two sold flights',
    how: 'An orphan night between two bookings is the empty seat. Price that run so one stay can cover it.',
  },
  direct_flash: {
    from: 'Retail',
    idea: 'A short direct offer when the shelf price is high',
    how: 'When the list rate sits above nearby cabins, a direct offer can book the night without a public cut on Airbnb or Vrbo.',
  },
};

const byId = new Map(MOVES.map((m) => [m.id, m]));

export function isMoveId(id) {
  return byId.has(id);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function trendPulse(trends) {
  const rows = (trends && trends.summary) || [];
  const scored = rows.filter((r) => num(r.delta_pct) != null);
  if (!scored.length) return null;
  scored.sort((a, b) => Math.abs(b.delta_pct) - Math.abs(a.delta_pct));
  const top = scored[0];
  return { term: top.term, delta_pct: Math.round(top.delta_pct) };
}

function nightsFor(id, moves) {
  const list = moves || [];
  if (id === 'powder_surge') return list.filter((m) => m.action === 'raise' && (m.strategy_tag === 'event_weather_surge' || num(m.snow_in) >= 2));
  if (id === 'scarcity_surge') return list.filter((m) => m.action === 'raise' && m.strategy_tag !== 'event_weather_surge');
  if (id === 'direct_flash') return list.filter((m) => m.strategy_tag === 'comp_undercut_defend');
  if (id === 'tactical_fill') return list.filter((m) => m.action === 'lower' && m.strategy_tag !== 'comp_undercut_defend');
  if (id === 'gap_bridge') return list.filter((m) => m.action === 'lower');
  return list.filter((m) => m.action === 'hold');
}

function compGapPct(moves) {
  const rows = (moves || []).filter((m) => num(m.mkt_median) && num(m.current_rate));
  if (!rows.length) return null;
  const avg = rows.reduce((s, m) => s + (m.current_rate - m.mkt_median) / m.mkt_median, 0) / rows.length;
  return Math.round(avg * 100);
}

function rankPlays({ plan, gaps, wkndOcc, trend, directShare, compGap }) {
  const moves = (plan && plan.top_moves) || [];
  const snow = num(plan && plan.active_drivers && plan.active_drivers.snow_10d_in) || 0;
  const raises = moves.filter((m) => m.action === 'raise');
  const lowers = moves.filter((m) => m.action === 'lower');
  const raiseN = plan && plan.raise_count != null ? plan.raise_count : raises.length;
  const lowerN = plan && plan.lower_count != null ? plan.lower_count : lowers.length;
  const powder = nightsFor('powder_surge', moves).length;
  const scarce = nightsFor('scarcity_surge', moves).length;
  const flash = nightsFor('direct_flash', moves).length;
  const fill = nightsFor('tactical_fill', moves).length;
  const gap = gaps && gaps.longest && gaps.longest.len >= 3;
  const openGap = gaps && num(gaps.open30) != null && gaps.open30 >= 12;
  const trendUp = trend && trend.delta_pct >= 8;
  const trendDown = trend && trend.delta_pct <= -8;
  const directWeak = directShare != null && directShare < 15;
  const pricedHigh = compGap != null && compGap >= 12;
  const pricedLow = compGap != null && compGap <= -8;
  const scores = {
    powder_surge: (snow >= 4 ? 40 : snow >= 2 ? 16 : 0) + powder * 12 + (trendUp ? 4 : 0),
    scarcity_surge: (wkndOcc != null && wkndOcc >= 55 ? 28 : 0) + scarce * 8 + (trendUp ? 10 : 0) + (pricedLow && wkndOcc != null && wkndOcc >= 50 ? 12 : 0),
    gap_bridge: (gap ? 36 : 0) + (openGap ? 8 : 0) + (lowers.length ? 6 : 0),
    direct_flash: flash * 14 + (directWeak && flash ? 12 : 0) + (pricedHigh ? 18 : 0),
    tactical_fill: fill * 10 + (trendDown ? 14 : 0) + (lowerN > raiseN ? 8 : 0) + (pricedHigh ? 8 : 0) + (openGap && !gap ? 6 : 0),
    hold_firm: 8 + (raiseN === 0 && lowerN === 0 ? 10 : 0) + (trendUp && raiseN === 0 ? 6 : 0),
  };
  return Object.entries(scores)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id, score]) => ({ id, score }));
}

function nightLine(nights) {
  if (!nights.length) return 'No open night is asking for this.';
  const n = nights[0];
  const more = nights.length > 1 ? `, and ${nights.length - 1} more in the night plan` : '';
  const from = n.current_rate != null ? `$${Math.round(n.current_rate)}` : 'the current rate';
  const to = n.suggested_rate != null ? `$${Math.round(n.suggested_rate)}` : from;
  return `${n.date_label || n.stay_date}: ${from} to ${to}${more}.`;
}

function dots({ plan, gaps, wkndOcc, trend, directShare }) {
  const bits = [];
  const snow = num(plan && plan.active_drivers && plan.active_drivers.snow_10d_in);
  if (snow) bits.push(`${snow} inches of snow in the 10-day forecast`);
  if (wkndOcc != null) bits.push(`weekend occupancy at ${Math.round(wkndOcc)}%`);
  if (gaps && gaps.longest && gaps.longest.len >= 3) bits.push(`${gaps.longest.len} open nights in a row from ${gaps.longest.from}`);
  if (gaps && gaps.open30 != null) bits.push(`${gaps.open30} of the next 30 nights open`);
  if (trend) {
    const dir = trend.delta_pct > 0 ? 'up' : trend.delta_pct < 0 ? 'down' : 'flat';
    bits.push(`${trend.term} search interest ${dir} ${Math.abs(trend.delta_pct)}% versus the prior month`);
  }
  if (directShare != null) bits.push(`direct bookings at ${directShare}% of revenue`);
  return bits;
}

const SOURCE_GAPS = [
  ['hospitable', 'Hospitable stays', 'Occupancy, pace, channel mix, and the booking score all come from stays.'],
  ['pricelabs_rates', 'PriceLabs listing rates', 'The night plan needs the current rate on each open night.'],
  ['pricelabs_market', 'PriceLabs market percentiles', 'Competitor position needs the 3-bedroom median, not a guess.'],
  ['weather', 'Weather outlook', 'Powder and mild-day moves need the snow and temperature forecast.'],
  ['comps', 'Nearby comp calendars', 'A hold or a direct offer needs the rates on comparable cabins.'],
  ['trends', 'Google Trends', 'Search interest is what says demand is rising or falling before the calendar fills.'],
  ['bookings', 'Paid booking history', 'The nightly check can only learn from stays that actually booked.'],
];

export function missingSources(feeds) {
  if (!feeds) return [];
  return SOURCE_GAPS.filter(([id]) => feeds[id] === false).map(([id, name, why]) => ({
    id,
    name,
    text: `${name} is not on this sync. Adding it would ground the next play. ${why}`,
  }));
}

function checkLine(learning, choice, moveName) {
  const scored = learning && learning.total_scored ? learning.total_scored : 0;
  const hit = learning ? learning.overall_hit_rate_pct : null;
  const rev = learning ? Math.round(Number(learning.total_rev_delta) || 0) : 0;
  const pref = choice
    ? ` Today you ${choice.choice === 'approve' ? 'approved' : choice.choice === 'reject' ? 'rejected' : 'edited'} ${moveName}.`
    : '';
  if (!scored) {
    return `The nightly check scores a recommendation after that night passes, against the booking that did or did not happen. Nothing is scored yet.${pref} Hold Firm is the shadow.`;
  }
  const sign = rev > 0 ? '+' : '';
  return `The nightly check has scored ${scored} past nights, hit ${hit}%, and ${sign}$${Math.abs(rev)} versus the rate that was left in place.${pref} Those scores already teach the night plan. Hold Firm is the shadow.`;
}

export function cockpitPolicy({ plan, learning, gaps, wkndOcc, trends, directShare, choice, feeds }) {
  const trend = trendPulse(trends);
  const occ = num(wkndOcc);
  const share = num(directShare);
  const compGap = compGapPct((plan && plan.top_moves) || []);
  const ranked = rankPlays({ plan, gaps, wkndOcc: occ, trend, directShare: share, compGap });
  let chosen = ranked[0].id;
  if (choice && choice.choice === 'reject' && choice.move_id === chosen) {
    const next = ranked.find((r) => r.id !== chosen && r.score > 0);
    if (next) chosen = next.id;
  }
  const movesIn = (plan && plan.top_moves) || [];
  const connected = dots({ plan, gaps, wkndOcc: occ, trend, directShare: share });
  const moves = MOVES.map((m) => {
    const nights = nightsFor(m.id, movesIn).slice(0, 4);
    const carry = CARRY[m.id];
    return {
      id: m.id,
      name: m.name,
      chosen: m.id === chosen,
      score: (ranked.find((r) => r.id === m.id) || {}).score || 0,
      nights: nights.map((n) => ({
        stay_date: n.stay_date,
        date_label: n.date_label,
        current_rate: n.current_rate,
        suggested_rate: n.suggested_rate,
      })),
      line: nightLine(nights),
      carry,
    };
  });
  const picked = moves.find((m) => m.chosen);
  const edited = choice && choice.choice === 'edit' && choice.move_id === chosen ? num(choice.edited_rate) : null;
  return {
    chosen_id: chosen,
    moves,
    connected,
    carry: picked.carry,
    trend,
    edited_rate: edited,
    needs: missingSources(feeds),
    weighed: [
      {
        k: 'Search trends',
        text: trend
          ? `${trend.term} is ${trend.delta_pct > 0 ? 'up' : trend.delta_pct < 0 ? 'down' : 'flat'} ${Math.abs(trend.delta_pct)}% versus the prior month.`
          : (feeds && feeds.trends === false ? 'Not on this sync.' : 'No search trend on this sync.'),
      },
      {
        k: 'Competitor pricing',
        text: compGap == null
          ? (feeds && feeds.comps === false && feeds.pricelabs_market === false ? 'Not on this sync.' : 'No nearby median on the open nights yet.')
          : `Open nights sit ${Math.abs(compGap)}% ${compGap > 0 ? 'above' : compGap < 0 ? 'below' : 'at'} the nearby median.`,
      },
      {
        k: 'Demand gaps',
        text: gaps && gaps.longest && gaps.longest.len >= 3
          ? `${gaps.longest.len} open nights in a row, ${gaps.longest.from} to ${gaps.longest.to}.`
          : (gaps && gaps.open30 != null
            ? `${gaps.open30} of the next 30 nights are open.`
            : (feeds && feeds.pricelabs_rates === false ? 'Not on this sync.' : 'Open nights are not on this sync.')),
      },
    ],
    check: checkLine(learning, choice, (choice && byId.get(choice.move_id) ? byId.get(choice.move_id).name : picked.name)),
    note: 'Surfaced on this load. One play for the week, aimed at more bookings on Airbnb, Vrbo, or direct. The night plan still holds the rates. Nothing here is sent to Hospitable or PriceLabs.',
  };
}
