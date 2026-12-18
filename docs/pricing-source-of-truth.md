# Pricing source of truth

**Hard requirement:** every price a guest sees on breckhausaframe.com comes directly from Hospitable's live pricing, and matches what Hospitable charges at checkout to the cent. That covers nightly rates, minimum stays, the cleaning fee, the service fee, taxes, the total, and the refundable deposit. The site has no separate rate source, no rate table, no cached price, and no hardcoded amount. If the site can't show Hospitable's exact number, it shows no number at all.

## Authorities

| What the guest sees | Hospitable source | Worker route |
|---|---|---|
| Calendar nightly rate, minimum stay, check-in/check-out days | Guest booking calendar: `GET https://api.hospitable.com/bookings/api/widget/properties/{uuid}/calendar` (the same feed Hospitable's checkout uses) | `/api/availability` |
| Price list rows, total, deposit, and the checkout handoff | Quote: `POST https://api.hospitable.com/bookings/api/properties/1419246/quote` | `/api/quote` |

**The quote endpoint is the only authority for money.** Calendar rates are shown only for browsing. Once a stay is selected, the selected nights take their prices from that stay's quote (`nightly_breakdown`), overriding the calendar.

Do not use the management API calendar (`public.api.hospitable.com/v2/.../calendar`) for prices. It returns the host's base rate, before Hospitable's 4% direct-booking markup. In December 2026 that made the site show $1,200 / $750 / $750 for Jan 2–5 while checkout charged $1,248 / $780 / $780. The worker uses that calendar only as an availability fallback, and it never sends prices from it.

## One quote, three places

1. **Date picker:** when the guest picks a stay, the dialog calls `/api/quote` with `cache: 'no-store'`.
2. **Price list:** the dialog renders that quote's rows in Hospitable checkout order: `$X x N nights`, fees, discounts, `Service fee`, `Estimated taxes`, `Total`, then `+ Refundable security deposit` (not part of the total, as on Hospitable).
3. **Continue:** the dialog sends the guest straight to `https://booking.hospitable.com/book/74e2ebe3/1419246/{quote_id}`, the same quote Hospitable then re-validates and displays.

## Mismatch check (refuse, never guess)

`quoteView` (`worker/quote-view.js`, inlined in the worker) rejects a quote unless all of these hold:

- Each money node's `formatted_string` equals its integer `amount`.
- `nightly_breakdown` sums to `sub_total` and has one entry per night.
- `sub_total + fees − discounts + service fee + taxes + products == total`, to the cent.
- Check-in, checkout and guest counts equal what was asked.
- The deposit's formatted amount equals its cents.

If a check fails, `/api/quote` returns `502 quote_mismatch`. The browser runs `quoteAddsUp` again before painting. If either check fails, the dialog shows no amounts, only "We could not confirm the live price right now. Continue shows Hospitable's exact total." Continue then falls back to `/book`, which fetches a fresh quote on the server.

## Caching and freshness

- The worker caches nothing for prices. `/api/availability` and `/api/quote` both answer `Cache-Control: no-store`. The old 5-minute edge cache is gone.
- The browser refetches each calendar month when the dialog opens, and whenever the month was fetched more than 60 seconds ago.
- The browser refreshes the quote every 60 seconds while the dialog stays open on the same stay. A different stay or guest count clears the old numbers right away, so nothing from another stay is ever shown.
- Continue reuses the dialog's quote only if it is under 5 minutes old. Hospitable re-prices that `quote_id` on its own checkout page either way.
## When Hospitable is slow or down

| Failure | Behavior |
|---|---|
| Booking calendar fails or takes over 6 s | Availability falls back to the management calendar with no prices; cells show dates only. |
| Quote takes over 8 s (worker) or 10 s (browser) | The price list shows the "could not confirm" message. Continue uses `/book`, which also gives up after 8 s and sends the guest to Hospitable's booking widget with the dates filled in. |
| Hospitable says the dates are unavailable | Its own message appears in place of the price list. |
| Rate limit (15 quotes / minute per IP) | `429`; the price list shows the "could not confirm" message. |

## Tests

- `worker/quote-view.test.mjs` covers the pricing rules with real Hospitable responses (`worker/fixtures/`), the mismatch refusals, no caching, no hardcoded amounts in the dialog, and the 14px type floor.
- `worker/quote-route.test.mjs` makes live calls. It picks bookable stays from Hospitable's calendar and checks that calendar nights equal the quoted nights and that the quotes add up.
