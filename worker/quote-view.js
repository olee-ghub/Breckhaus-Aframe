// Pure quote display rules for the reserve dialog.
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

function moneyNode(node) {
  if (!node || typeof node !== "object") return null;
  if (node.formatted_string && node.amount != null && isFinite(+node.amount)) {
    return { cents: Math.round(+node.amount), text: String(node.formatted_string) };
  }
  if (node.value) return moneyNode(node.value);
  return null;
}

function isDepositLabel(label) {
  return /security|deposit/i.test(String(label || ""));
}

function pushMoneyLine(lines, label, node, sum) {
  if (isDepositLabel(label)) return { ok: false, sum: sum };
  var money = moneyNode(node);
  if (!money) return { ok: false, sum: sum };
  lines.push({ label: String(label), amount: money.text });
  return { ok: true, sum: sum + money.cents };
}

function quoteView(json) {
  var data = json && json.data;
  if (!data || typeof data.quote_id !== "string" || !data.quote_id) return null;
  var guests = data.num_guests || {};
  var adults = Number(guests.adults);
  var children = Number(guests.children);
  if (!isFinite(adults) || !isFinite(children)) return null;

  var lines = [];
  var sum = 0;
  var step;

  var sub = data.sub_total;
  var subLabel = (sub && sub.title) || "Stay";
  step = pushMoneyLine(lines, subLabel, sub, sum);
  if (!step.ok) return null;
  sum = step.sum;

  var fees = data.fees && typeof data.fees === "object" ? data.fees : {};
  var feeKeys = Object.keys(fees);
  for (var i = 0; i < feeKeys.length; i++) {
    if (isDepositLabel(feeKeys[i])) continue;
    var fee = fees[feeKeys[i]];
    if (!fee || typeof fee !== "object") continue;
    var feeLabel = fee.title || feeKeys[i];
    if (isDepositLabel(feeLabel)) continue;
    step = pushMoneyLine(lines, feeLabel, fee, sum);
    if (!step.ok) return null;
    sum = step.sum;
  }

  if (data.service_fee) {
    var serviceCents = moneyNode(data.service_fee);
    if (!serviceCents) return null;
    if (serviceCents.cents !== 0) {
      step = pushMoneyLine(lines, "Service fee", data.service_fee, sum);
      if (!step.ok) return null;
      sum = step.sum;
    }
  }

  var taxes = Array.isArray(data.taxes) ? data.taxes : [];
  var taxCents = 0;
  for (var t = 0; t < taxes.length; t++) {
    var taxMoney = moneyNode(taxes[t]);
    if (!taxMoney) return null;
    taxCents += taxMoney.cents;
  }
  if (taxes.length) {
    var taxText = formatUsdFromCents(taxCents);
    if (!taxText) return null;
    lines.push({ label: "Estimated taxes", amount: taxText });
    sum += taxCents;
  }

  var discounts = Array.isArray(data.discounts) ? data.discounts : [];
  for (var d = 0; d < discounts.length; d++) {
    var discount = discounts[d];
    var discountLabel = (discount && discount.title) || "Discount";
    step = pushMoneyLine(lines, discountLabel, discount, sum);
    if (!step.ok) return null;
    sum = step.sum;
  }

  var products = Array.isArray(data.products) ? data.products : [];
  for (var p = 0; p < products.length; p++) {
    var product = products[p];
    var productLabel = (product && (product.title || product.name)) || "Fee";
    step = pushMoneyLine(lines, productLabel, product && (product.value || product.price || product), sum);
    if (!step.ok) return null;
    sum = step.sum;
  }

  var total = moneyNode(data.total);
  if (!total) return null;
  if (sum !== total.cents) return null;
  if (!lines.length) return null;
  for (var n = 0; n < lines.length; n++) {
    if (isDepositLabel(lines[n].label)) return null;
  }

  return {
    quote_id: data.quote_id,
    checkin: data.checkin,
    checkout: data.checkout,
    nights: isFinite(+data.nights) ? +data.nights : null,
    adults: adults,
    children: children,
    lines: lines,
    total: total.text
  };
}

function cachedEntry(cache, key) {
  if (!cache || !key || !Object.prototype.hasOwnProperty.call(cache, key)) return null;
  return cache[key];
}

// A cached quote is provisional for 60s and only for this exact key.
// It is the final price only after that response is the latest one and no
// newer confirmation is still in flight. A failed or expired entry is pending:
// no dollar amount.
function priceDisplayMode(entry, now, inflight) {
  if (!entry || !entry.view || !entry.view.quote_id || !entry.view.total || !Array.isArray(entry.view.lines) || !entry.view.lines.length) return "pending";
  var age = now - entry.at;
  if (!(age >= 0) || age > 60000) return "pending";
  if (inflight || !entry.verified) return "confirming";
  return "confirmed";
}

// Lengths to warm before a guest picks checkout. The minimum stay, a 3-night
// stay, and a week. Duplicates are dropped. Callers still check that the
// checkout is legal.
function likelyStayLengths(minStay) {
  var min = Math.round(Number(minStay));
  if (!isFinite(min) || min < 1) min = 1;
  var lengths = [min];
  var extras = [3, 7];
  for (var i = 0; i < extras.length; i++) {
    if (extras[i] > min && lengths.indexOf(extras[i]) === -1) lengths.push(extras[i]);
  }
  return lengths;
}

export { formatUsdFromCents, quoteView, cachedEntry, priceDisplayMode, likelyStayLengths };
