# Strategy — how the radar ranks, and where it can be wrong

## The question

Not "will this protocol launch a token?" — the snapshot cannot say. The board
answers: **if a token launched against this exact record, what would the
market plausibly pay for it, and what should a farmer do meanwhile?**

## Screening (who is even a candidate)

A row must record no token (no mcap, no CoinGecko id, no symbol) and must not
be a claim on a token that already trades: Bridge / Canonical Bridge / Liquid
Staking / Liquid Restaking / Restaked BTC / CEX categories, versioned names
(`… V2`), whole-word wrapped/staked/staking names, and exchange-branded names
are all excluded. The 40 watchlist protocols are always in; below the $50M
floor, every protocol passing the same screen joins as an "early" row (138 of
them). Above-floor protocols the watchlist left out stay out — the house
screen already judged them (parent protocols, derivatives), and re-adding a
curator's sub-vault would double-count its parent.

## Valuation (comps-anchored-2)

`implied = TVL × category multiple × growth × maturity × breadth`

- **Category multiple.** From the 94 live-token protocols outside the
  derivative categories, each category's median mcap/TVL, shrunk toward the
  global median (0.24×) in log space with a 4-observation prior, clamped
  [0.03×, 1.5×]. Risk Curators price at 0.40× (1 comp, heavily shrunk), RWA
  0.26× (9 comps), Onchain Capital Allocator 0.09× (2 comps) — which is why
  Veda ($1.56B TVL) ranks below USDD ($1.06B TVL): the market pays far less
  per allocator TVL dollar.
- **Growth** `1 + 0.35·tanh(change_7d/25)`: momentum matters, a one-week
  spike cannot double a valuation.
- **Maturity** `0.55 + 0.45·(1 − e^(−age/540d))`: a long tokenless record is
  priceable; a month-old protocol is discounted, not excluded (unknown age
  counts as 365d).
- **Breadth** `1 + 0.02·min(chains−1, 10)`: distribution a launch inherits.

Range per row: 0.55×–1.8× the point estimate — honest about comp dispersion
(live mcap/TVL runs from ~0.02× to >3×).

## Farm plans

Generated per row from its own record, never hand-listed: category picks the
core action (curator vault deposit, lending supply+borrow, LP, RWA mint,
perps hedge…), the cheapest chain it runs on picks where, TVL sizes capital
($75–$500), age sets the hold (35–75 days). Six steps each, with cost and
time, ending in claim hygiene (only links the protocol itself publishes;
never pay to claim).

## Limits

- TVL is the only size signal in the snapshot — no revenue, users or fees.
  Curator TVL is other protocols' money, so curator implied values are the
  board's most contestable claim; the shrinkage prior is the guardrail.
- "Records no token" is DefiLlama's record, not proof; a listed protocol may
  already have a token elsewhere.
- 7-day change is one noisy week; tanh bounds its say to ±35%.
- A farm plan assumes a points/snapshot reward that may never come. Capital
  figures are sizing guidance, not financial advice.
