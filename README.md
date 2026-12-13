# Token Launch Radar: Rank the Protocols With No Token Yet

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/3564966480/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/3564966480/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

> **Status: NOT SUBMITTED — prepared entry only, awaiting the user's confirmation.**

Entry for the make.fun bounty ["Build the best token launch radar"](https://make.fun/bounty/token-radar-01)
($1,325, 10 places paid, ends Mon 14 Dec 2026 10:00 UTC / 18:00 CST).

## What it does

`main.ts` (Node 22, standard library only) reads the sealed DefiLlama snapshot
at `/input/snapshot.json` (758 protocols, fetched 2026-11-14), ranks the
protocols that record no token by an **implied launch value**, and writes
`/output/board.json`, `/output/data.js`, copies `dashboard/` and
`screenshots/` to `/output`, and writes `/output/dossier.json` with
`buildDossier` from `vendor/makefun-board.ts` (kit copy, verbatim).

The board holds **178 rows**: all 40 watchlist protocols (≥$50M TVL, no token
recorded, not a wrapped/staked product) plus 138 early protocols below that
floor passing the same screen. Wrapped, staked, bridged, versioned and
exchange-branded products are excluded at every size; protocols whose token
already trades are never ranked — they are the comparable set.

## The ranking model (`comps-anchored-2`, in `lib/model.ts`)

```
implied = TVL × category multiple
        × (1 + 0.35·tanh(change_7d / 25))            momentum, bounded ±35%
        × (0.55 + 0.45·(1 − e^(−age_days / 540)))    maturity
        × (1 + 0.02·min(chains − 1, 10))              distribution breadth
```

The **category multiple** is measured from the snapshot itself: the median
mcap/TVL of the category's live-token protocols (94 comps; global median
0.24×), shrunk toward the global median in log space with a prior worth 4
observations and clamped to [0.03×, 1.5×]. A lending dollar and a curator
dollar are not priced alike, and one wild comp cannot crown a row. No protocol
name is special-cased; the same function scores every row. Each row also
carries a 0.55×–1.8× implied range and a six-step farm plan derived from its
own record (category → core action, cheapest chain → where to farm, TVL →
capital, age → hold), every step with a cost and a time. See `STRATEGY.md`.

Top of the board on this snapshot: Steakhouse Financial ($1.07B implied),
Gauntlet ($679M), USDD ($187M), Veda ($129M), Nonce Capital ($106M).

## The dashboard

`dashboard/` is a static page (no network, no framework) rendering
`window.RADAR` from `data.js`: KPI strip, top-3 podium with bear/bull ranges,
a filterable/sortable board (search, category, chain, watchlist/early), a
per-protocol detail drawer (factor breakdown + farm plan), a Live comps tab
showing the measured category multiples, and a Method tab stating the model.
Deep links: `#detail=gauntlet`, `#cat=RWA&seg=watchlist`, `#tab=live`.

## How to run it

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# then open out/dashboard/index.html
```

Deterministic: no clock, no randomness, no network — two runs write
byte-identical output. `board.json`, `data.js` and `dossier.json` at the
repository root are the generated output on the kit snapshot, kept so the
dashboard renders straight from a clone.

## Files

- `main.ts` — entry program.
- `lib/model.ts` — screening, valuation, farm plans, gate self-check.
- `vendor/makefun-board.ts` — make.fun dossier library, kit copy verbatim.
- `dashboard/` — `index.html`, `app.css`, `app.js` (~32 KB total).
- `screenshots/` — board, Gauntlet detail, RWA-filtered view (1280×900).
- `board.json`, `data.js`, `dossier.json` — generated output (see above).
- `STRATEGY.md` — model rationale and limits.
- `LICENSE` — MIT.
