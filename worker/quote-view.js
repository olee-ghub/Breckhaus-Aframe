// Pure pricing rules for the Reserve dialog. Hospitable is the only price
// authority: every amount shown comes from its booking calendar or its quote
// response, and a quote whose lines do not add up to its total is refused.
// These functions are inlined into breckhaus-basecamp-test.js so that worker
// stays one deployable file. quote-view.test.mjs checks the copy still matches.

function formatUsdFromCents(cents) {
  var n = Math.round(Number(cents));
  if (!isFinite(n)) return null;
  var sign = n < 0 ? "-" : "";
  var abs = Math.abs(n);
  var dollars = Math.floor(abs / 100);
  var rem = abs % 100;
  var grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sign + "$" + grouped + "." + (rem < 10 ? "0" : "") + rem;
}

function decimalToCents(text) {
  var m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(text == null ? "" : text).trim());
  if (!m) return null;
  var frac = (m[2] || "") + "00";
  return Number(m[1]) * 100 + Number(frac.slice(0, 2));
}

// Hospitable money node: { amount: "45000", formatted_string: "$450.00" },
// sometimes wrapped as { value: {...}, title }. The formatted text must agree
// with the integer cents or the node is rejected.
function moneyNode(node) {
  if (!node || typeof node !== "object") return null;
  if (node.formatted_string != null && node.amount != null) {
    if (!/^-?\d+$/.test(String(node.amount))) return null;
    var cents = Number(node.amount);
    var text = String(node.formatted_string).trim();
    if (text !== formatUsdFromCents(cents)) return null;
    return { cents: cents, text: text };
  }
  if (node.value && typeof node.value === "object") return moneyNode(node.value);
  return null;
}

function listOf(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    return Object.keys(value).map(function (k) {
      var item = value[k];
      if (item && typeof item === "object" && !item.title) return Object.assign({ title: k }, item);
      return item;
    });
  }
  return [];
}

// Booking calendar day from Hospitable's own guest calendar (the one its
// checkout uses). Prices there are guest prices in dollars.
function bookingCalendarDays(raw, dates) {
  var src = raw && typeof raw === "object" ? raw : {};
  return dates.map(function (date) {
    var d = src[date + "T00:00"];
    if (!d || typeof d !== "object") {
      return { date: date, available: false, reason: "missing", min_stay: null, max_stay: null, closed_for_checkin: true, closed_for_checkout: true, price: null };
    }
    var available = d.available === true;
    var cents = typeof d.price === "number" && isFinite(d.price) && d.price >= 0 ? Math.round(d.price * 100) : null;
    var minStay = typeof d.min_stay === "number" && isFinite(d.min_stay) ? d.min_stay : null;
    var maxStay = typeof d.max_stay === "number" && isFinite(d.max_stay) ? d.max_stay : null;
    return {
      date: date,
      available: available,
      reason: available ? "AVAILABLE" : "UNAVAILABLE",
      min_stay: minStay,
      max_stay: maxStay,
      closed_for_checkin: d.checkin !== true,
      closed_for_checkout: d.checkout !== true,
      price: available && cents != null ? { amount: cents, formatted: formatUsdFromCents(cents) } : null
    };
  });
}

// Rows in Hospitable checkout order: nights, fees, discounts, service fee,
// estimated taxes, then the total. The deposit is shown under the total and
// is not part of it, as on Hospitable's checkout.
function quoteView(json, expect) {
  var data = json && json.data;
  if (!data || typeof data.quote_id !== "string" || !data.quote_id) return null;
  if (expect) {
    var guests = data.num_guests || {};
    if (data.checkin !== expect.checkin || data.checkout !== expect.checkout) return null;
    if (Number(guests.adults) !== expect.adults || Number(guests.children) !== expect.children) return null;
  }

  var rows = [];
  var sum = 0;

  var sub = data.sub_total;
  var subMoney = moneyNode(sub);
  if (!subMoney || !sub || typeof sub.title !== "string" || !sub.title.trim()) return null;
  rows.push({ label: sub.title.trim(), amount: subMoney.text, cents: subMoney.cents });
  sum += subMoney.cents;

  var nightly = [];
  var breakdown = data.nightly_breakdown && typeof data.nightly_breakdown === "object" ? data.nightly_breakdown : {};
  var nightDates = Object.keys(breakdown).sort();
  var nightSum = 0;
  for (var i = 0; i < nightDates.length; i++) {
    var nc = decimalToCents(breakdown[nightDates[i]]);
    if (nc == null) return null;
    nightSum += nc;
    nightly.push({ date: nightDates[i], amount: formatUsdFromCents(nc), cents: nc });
  }
  if (!nightly.length || nightSum !== subMoney.cents) return null;
  if (data.nights != null && Number(data.nights) !== nightly.length) return null;

  var fees = listOf(data.fees);
  for (var f = 0; f < fees.length; f++) {
    var fee = fees[f];
    var feeMoney = moneyNode(fee);
    if (!feeMoney || !fee.title) return null;
    if (feeMoney.cents === 0) continue;
    rows.push({ label: String(fee.title), amount: feeMoney.text, cents: feeMoney.cents });
    sum += feeMoney.cents;
  }

  var discounts = listOf(data.discounts);
  for (var d = 0; d < discounts.length; d++) {
    var discount = discounts[d];
    var discountMoney = moneyNode(discount);
    if (!discountMoney || !discount.title) return null;
    if (discountMoney.cents === 0) continue;
    var off = -Math.abs(discountMoney.cents);
    rows.push({ label: String(discount.title), amount: formatUsdFromCents(off), cents: off });
    sum += off;
  }

  if (data.service_fee) {
    var service = moneyNode(data.service_fee);
    if (!service) return null;
    if (service.cents !== 0) {
      rows.push({ label: "Service fee", amount: service.text, cents: service.cents });
      sum += service.cents;
    }
  }

  var taxes = listOf(data.taxes);
  var taxCents = 0;
  for (var t = 0; t < taxes.length; t++) {
    var tax = moneyNode(taxes[t]);
    if (!tax) return null;
    taxCents += tax.cents;
  }
  if (taxes.length) {
    rows.push({ label: "Estimated taxes", amount: formatUsdFromCents(taxCents), cents: taxCents });
    sum += taxCents;
  }

  var products = listOf(data.products);
  for (var p = 0; p < products.length; p++) {
    var product = products[p];
    var productMoney = moneyNode(product && (product.value || product.price || product));
    var productLabel = product && (product.title || product.name);
    if (!productMoney || !productLabel) return null;
    if (productMoney.cents === 0) continue;
    rows.push({ label: String(productLabel), amount: productMoney.text, cents: productMoney.cents });
    sum += productMoney.cents;
  }

  var total = moneyNode(data.total);
  if (!total || sum !== total.cents) return null;

  var deposit = null;
  var dep = data.security_deposit && data.security_deposit.amount;
  if (dep && dep.amount_in_cents != null) {
    var depCents = Number(dep.amount_in_cents);
    if (!isFinite(depCents) || String(dep.formatted_amount || "").trim() !== formatUsdFromCents(depCents)) return null;
    if (depCents > 0) deposit = { label: "+ Refundable security deposit", amount: formatUsdFromCents(depCents), cents: depCents };
  }

  return {
    quote_id: data.quote_id,
    checkin: data.checkin,
    checkout: data.checkout,
    nights: nightly.length,
    adults: Number((data.num_guests || {}).adults),
    children: Number((data.num_guests || {}).children),
    nightly: nightly,
    rows: rows,
    total: { label: "Total", amount: total.text, cents: total.cents },
    deposit: deposit
  };
}

// Client-side gate before anything is painted: the rows must add up to the
// total, to the cent, or nothing is shown.
function quoteAddsUp(view) {
  if (!view || !Array.isArray(view.rows) || !view.rows.length || !view.total) return false;
  var sum = 0;
  for (var i = 0; i < view.rows.length; i++) {
    var row = view.rows[i];
    if (!row || typeof row.cents !== "number" || row.amount !== formatUsdFromCents(row.cents)) return false;
    sum += row.cents;
  }
  if (view.total.amount !== formatUsdFromCents(view.total.cents)) return false;
  return sum === view.total.cents;
}

export { formatUsdFromCents, decimalToCents, moneyNode, listOf, bookingCalendarDays, quoteView, quoteAddsUp };
