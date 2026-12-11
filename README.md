# Token Launch Radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zhonghao666/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zhonghao666/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

Entry for the [make.fun](https://make.fun) bounty **Build the best token launch radar**
([token-radar-01](https://make.fun/bounty/token-radar-01), $1,325 prize pool).

Which pre-token protocol is worth farming next, and what exactly do you do about it?
This program reads the sealed DefiLlama snapshot, scores **every** rankable pre-token
protocol (all 40 watchlist names plus the early field below the $50M floor — 192 rows on
this snapshot), and writes a ranked board plus a static dashboard with a concrete,
costed farm plan for each protocol.

## Run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# then open out/dashboard/index.html (data.js is written beside it)
```

Node 22+, standard library only, no network calls in the entry code.

## Model (radar-2)

```
implied value = TVL × category multiple × momentum × maturity × reach
category multiple = median live mcap/TVL in the category, shrunk toward the global
                    median by sample size, capped where TVL is other people's managed
                    assets (risk curators ≈0.09×, allocators ≈0.10×, liquid staking ≈0.06×)
momentum = 1 + 0.35·tanh(change_7d / 30)          (saturating; missing data discounted)
maturity = 0.55 + 0.45·(1 − e^(−age_days/540))    (decays slightly after ~3 silent years)
reach    = 1 + 0.04·log2(chains)                  (capped at 1.16)
```

Nothing is hard-coded and no protocol name is special-cased: rerun on a fresher snapshot
and every multiple, rank, probability and farm plan recomputes. Wrapped, staked, bridged
and exchange products are excluded exactly as the snapshot's watchlist defines them.
Each row also carries a launch-probability proxy and an expected airdrop pool
(5% of implied value × probability), so farming time can be allocated by expected value,
not just by size.

## Dashboard

Sortable, searchable board with signal / category / chain filters, a per-protocol detail
panel (full model breakdown + step-by-step farm plan with costs and times), a live-token
comparison view showing the comparables the multiples are calibrated from, and a model
explainer with the live category multiples. Screenshots in `screenshots/` show the board,
a detail view and a filtered view.

Implied values are model estimates for prioritising farming time, not financial advice.
Never pay to claim an airdrop.

MIT licensed. Built for [make.fun](https://make.fun/bounty/token-radar-01).
