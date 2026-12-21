// Short booking calls for the overview. Every number comes from the sync.
// A missing feed is named. Nothing here invents a rate or writes one.

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function money(n) {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

function pct(n) {
  return `${Math.round(n)}%`;
}

function paceWindow(pace, days) {
  const row = pace && pace[String(days)];
  if (!row || num(row.cur_pct) == null || num(row.ly_pct) == null) return null;
  const gap = num(row.gap_pts);
  return {
    cur: Math.round(row.cur_pct),
    ly: Math.round(row.ly_pct),
    gap: gap == null ? Math.round(row.cur_pct - row.ly_pct) : Math.round(gap),
  };
}

function chosenPlay(agent) {
  const moves = (agent && agent.moves) || [];
  return moves.find((m) => m.chosen) || null;
}

function nextOpenEvent(events) {
  return (events || []).find((e) => e && e.open > 0 && e.status !== 'LOCKED') || null;
}

export function bookingsBrief({
  agent, gaps, pace, wknd, mid, trend, direct, directLy, stats, snow, events, rp, compGap, feeds,
}) {
  const play = chosenPlay(agent);
  const p60 = paceWindow(pace, 60);
  const p30 = paceWindow(pace, 30);
  const event = nextOpenEvent(events);
  const ytd = stats && stats.ytd;
  const ly = stats && stats.ly_ytd;
  const books = stats && stats.on_books_next365;
  const snowIn = num(snow);
  const wkndOcc = wknd && num(wknd.occ);
  const midOpen = mid && num(mid.open);
  const share = num(direct);
  const shareLy = num(directLy);
  const gap = num(compGap);

  const weekEvidence = [];
  if (gaps && num(gaps.open30) != null) weekEvidence.push(`${gaps.open30} of the next 30 nights are open`);
  if (gaps && gaps.longest && gaps.longest.len >= 3) {
    weekEvidence.push(`${gaps.longest.len} open nights in a row, ${gaps.longest.from} to ${gaps.longest.to}`);
  }
  if (snowIn) weekEvidence.push(`${snowIn} inches of snow in the 10-day forecast`);
  if (trend) weekEvidence.push(`${trend.term} search interest ${trend.delta_pct > 0 ? 'up' : trend.delta_pct < 0 ? 'down' : 'flat'} ${Math.abs(trend.delta_pct)}%`);

  let weekCall;
  let weekDo;
  if (play && gaps && gaps.longest && gaps.longest.len >= 3 && play.id === 'gap_bridge') {
    weekCall = `${gaps.longest.len} open nights sit together, ${gaps.longest.from} to ${gaps.longest.to}.`;
    weekDo = ['Price that run so one stay can cover it.', play.line].filter(Boolean).join(' ');
  } else if (play) {
    weekCall = `${play.name}. ${play.line || 'The night plan has the rate.'}`;
    weekDo = (play.carry && play.carry.how) || 'Use the rate already on the night plan.';
  } else if (gaps && gaps.longest && gaps.longest.len >= 3) {
    weekCall = `${gaps.longest.len} open nights sit together, ${gaps.longest.from} to ${gaps.longest.to}.`;
    weekDo = 'Price that run so one stay can cover it. Leave the booked nights alone.';
  } else {
    weekCall = 'No weekly play is on this sync.';
    weekDo = 'Wait for the night plan before moving a rate.';
  }

  let monthCall;
  let monthDo;
  const monthEvidence = [];
  if (p60) {
    monthEvidence.push(`Next 60 nights are ${p60.cur}% booked, versus ${p60.ly}% last year`);
    if (p30) monthEvidence.push(`Next 30 nights are ${p30.cur}% booked, versus ${p30.ly}% last year`);
  } else {
    monthEvidence.push('Pace versus last year is not on this sync');
  }
  if (wkndOcc != null) monthEvidence.push(`Weekend occupancy over the next 60 nights is ${pct(wkndOcc)}`);
  if (midOpen != null) monthEvidence.push(`${midOpen} midweek nights in the next 60 are open`);
  if (gaps && gaps.weekends && gaps.weekends.length) {
    monthEvidence.push(`Open weekends: ${gaps.weekends.slice(0, 2).join(' and ')}`);
  }

  if (p60 && p60.gap < -2) {
    monthCall = `The next 60 nights are ${Math.abs(p60.gap)} points behind last year.`;
    monthDo = midOpen
      ? `Fill the ${midOpen} open midweek nights. Keep the weekend rate while weekends are still the scarce nights.`
      : 'Fill the open nights. Keep the weekend rate while weekends are still the scarce nights.';
  } else if (p60 && p60.gap > 2) {
    monthCall = `The next 60 nights are ${p60.gap} points ahead of last year.`;
    monthDo = 'Hold the rate. The calendar is already ahead, so a cut would give away nights that are selling.';
  } else if (p60) {
    monthCall = `The next 60 nights are within ${Math.abs(p60.gap)} points of last year.`;
    monthDo = 'Hold the plan. Move only the nights the night plan already marks.';
  } else if (gaps && num(gaps.open30) != null) {
    monthCall = `${gaps.open30} of the next 30 nights are still open.`;
    monthDo = 'Work the open nights. Pace versus last year is not on this sync, so do not invent a gap.';
  } else {
    monthCall = 'The next 60 nights are not on this sync.';
    monthDo = 'Add the PriceLabs calendar before changing the midterm rate.';
  }

  const seasonEvidence = [];
  if (snowIn) seasonEvidence.push(`${snowIn} inches of snow in the 10-day forecast`);
  if (event) {
    seasonEvidence.push(`${event.name} is ${event.days_out} days out, ${event.booked} of ${event.nights} nights booked`);
    if (event.open_list != null && event.mkt_3br_med != null) {
      seasonEvidence.push(`Open ${event.name} nights list at ${money(event.open_list)}, versus a ${money(event.mkt_3br_med)} 3-bedroom median`);
    }
  } else if (feeds && feeds.bookings === false) {
    seasonEvidence.push('Paid stays are not on this sync');
  } else {
    seasonEvidence.push('The next peak weeks on the calendar are booked');
  }

  let seasonCall;
  let seasonDo;
  if (event && event.open_list != null && event.mkt_3br_med != null && event.open_list > event.mkt_3br_med && event.booked === 0) {
    seasonCall = `${event.name} is still open, and the list rate is above the 3-bedroom median.`;
    seasonDo = `Hold the public rate on ${event.name}. Use a direct offer for the open nights rather than a cut on Airbnb or Vrbo.`;
  } else if (event && event.booked > 0) {
    seasonCall = `${event.name} is partly booked, ${event.booked} of ${event.nights} nights.`;
    seasonDo = `Sell the ${event.open} open ${event.name} nights as one stay. Do not discount the nights already booked.`;
  } else if (event) {
    seasonCall = `${event.name} is open, ${event.days_out} days out.`;
    seasonDo = `Put ${event.name} in the title guests see this week. Price the open nights from the night plan, not from a blanket sale.`;
  } else if (snowIn != null && snowIn >= 4) {
    seasonCall = `The forecast has ${snowIn} inches of snow.`;
    seasonDo = 'Raise only the nights the forecast covers. Leave the dry nights on the current rate.';
  } else {
    seasonCall = 'No open peak week is left on the event list.';
    seasonDo = 'Protect the booked peak nights. Spend the next push on the open shoulder nights.';
  }

  const yearEvidence = [];
  if (ytd && ly && num(ytd.revenue) != null && num(ly.revenue) != null) {
    yearEvidence.push(`Year to date is ${money(ytd.revenue)}, versus ${money(ly.revenue)} on the same dates last year`);
    if (num(ytd.occupancy) != null && num(ly.occupancy) != null) {
      yearEvidence.push(`Occupancy is ${pct(ytd.occupancy)}, versus ${pct(ly.occupancy)} last year`);
    }
  } else {
    yearEvidence.push('Year-to-date stays are not on this sync');
  }
  if (books && num(books.revenue) != null) {
    yearEvidence.push(`${money(books.revenue)} is already on the books for the next 365 nights`);
  }
  if (share != null) {
    yearEvidence.push(shareLy != null
      ? `Direct is ${share}% of this year's revenue, versus ${shareLy}% last year`
      : `Direct is ${share}% of this year's revenue`);
  }

  let yearCall;
  let yearDo;
  if (ytd && ly && num(ly.revenue) > 0 && ytd.revenue < ly.revenue) {
    const behind = Math.round(ly.revenue - ytd.revenue);
    yearCall = `Year to date is ${money(behind)} behind the same dates last year.`;
    yearDo = 'Recover that gap on open peak weeks and open midweeks. Do not cut a night that is already booked.';
  } else if (ytd && ly && num(ly.revenue) > 0) {
    yearCall = `Year to date is ${money(ytd.revenue - ly.revenue)} ahead of the same dates last year.`;
    yearDo = 'Keep the booked rate. Put the next effort on the open nights still ahead.';
  } else {
    yearCall = 'The year comparison is not on this sync.';
    yearDo = 'Add Hospitable stays before judging the year.';
  }
  if (share != null && shareLy != null && share + 2 < shareLy) {
    yearDo += ` Direct is ${shareLy - share} points behind last year, so send the next open-night offer to past guests first.`;
  }

  let beatCall;
  let beatDo;
  const beatEvidence = [];
  if (gap != null) {
    beatEvidence.push(`Open nights sit ${Math.abs(gap)}% ${gap > 0 ? 'above' : gap < 0 ? 'below' : 'at'} the nearby median`);
  } else {
    beatEvidence.push('The nearby median is not on this sync');
  }
  if (rp && num(rp.occ && rp.occ.me) != null && num(rp.occ && rp.occ.mkt3) != null) {
    beatEvidence.push(`Occupancy is ${pct(rp.occ.me)}, versus ${pct(rp.occ.mkt3)} for the 3-bedroom market`);
  }
  if (rp && num(rp.adr && rp.adr.me) != null && num(rp.adr && rp.adr.mkt3) != null) {
    beatEvidence.push(`ADR is ${money(rp.adr.me)}, versus ${money(rp.adr.mkt3)} for the 3-bedroom market`);
  }

  if (gap != null && gap >= 8 && p60 && p60.gap < -2) {
    beatCall = `Open nights are ${gap}% above the nearby median, and pace is behind.`;
    beatDo = 'Keep the public rate. Make the open nights easier to book direct, where the guest sees the same house without the channel fee.';
  } else if (gap != null && gap <= -8 && wkndOcc != null && wkndOcc >= 50) {
    beatCall = `Open nights are ${Math.abs(gap)}% below the nearby median, and weekends are filling.`;
    beatDo = 'Raise the open weekend nights toward the median. The cheaper rate is not buying occupancy you still need.';
  } else if (gap != null && gap >= 8) {
    beatCall = `Open nights are ${gap}% above the nearby median.`;
    beatDo = 'Hold that premium on nights that are selling. Use a direct offer only on the nights still open.';
  } else if (gap != null) {
    beatCall = `Open nights sit ${Math.abs(gap)}% ${gap >= 0 ? 'above' : 'below'} the nearby median.`;
    beatDo = 'Stay with the night plan. The gap versus nearby cabins is not large enough to reset the week.';
  } else {
    beatCall = 'Competitor rates are not on this sync.';
    beatDo = 'Add nearby comp calendars before changing position against the county.';
  }

  const horizons = [
    { id: 'week', label: 'This week', call: weekCall, action: weekDo, evidence: weekEvidence },
    { id: 'month', label: 'Next 60 days', call: monthCall, action: monthDo, evidence: monthEvidence },
    { id: 'season', label: 'This season', call: seasonCall, action: seasonDo, evidence: seasonEvidence },
    { id: 'year', label: 'This year', call: yearCall, action: yearDo, evidence: yearEvidence },
    { id: 'comps', label: 'Versus nearby cabins', call: beatCall, action: beatDo, evidence: beatEvidence },
  ];

  const headline = p60 && p60.gap < -2
    ? monthCall
    : (play ? `${play.name} is the move this week.` : weekCall);

  return {
    headline,
    horizons,
    note: 'Each line uses a number already on this sync. Nothing here changes a Hospitable or PriceLabs rate.',
  };
}
