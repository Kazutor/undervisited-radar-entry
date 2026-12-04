[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Kazutor/undervisited-radar-entry/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Kazutor/undervisited-radar-entry/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

# Undervisited Radar — logistic breakout forecaster

One program reads a snapshot of Roblox game records and ranks the games under
25,000 visits most likely to pass 100,000 visits within the next 30 days
(`node main.ts`).

## Method

A logistic breakout-probability model fitted on the kit's 12 practice snapshots
(2,325 eligible games, 68 breakouts). Each game gets 23 features:

- **Level** — log of the mean daily visits of the last 3 days.
- **Growth, spike-proof** — two trend estimates: the log ratio of the medians
  of the last 7 vs the previous 7 non-zero days, and the log ratio of the last
  3 vs the 3 days before them. Medians, not means, so one spike day cannot
  fake growth; the model takes the smaller of the two, so a spike that is
  already decaying is caught.
- **Shape** — last-day vs previous-two-days ratio (a spike tail in decline),
  max / robust-level spike ratio, last-3 / robust-level surge, and the R² and
  slope of a log-linear fit over all non-zero days. Smooth sustained growth
  scores high; spike-and-fade scores low. A spike day more than 3× the recent
  level never broke out in practice.
- **Quality** — favorites share and average session length, the brief's two
  staying-power signals.
- **Launch window** — log slope and rise since the first non-zero day, the only
  trend signal a 1–4-day-old launch has.
- **Structure** — an extrapolated 30-day total, level × Σ(1+r)^t, over the
  visits still needed to reach 100,000. New launches use a fixed 6%/day prior:
  their history cannot show whether the launch sustains or fades (only ~6%
  of them break out in practice).

**Decision.** Rank eligible games by breakout probability; pick those above
0.20, at most 10. A no-breakout week is answered with an empty list: the gate
fires when the established games' daily visits drift down (last-7-days total
below first-7-days total) AND at most 3 games score above 0.25. In practice
that combination is true for all three no-breakout weeks and false for every
week where games broke out (the one low-drift breakout week, p06, has 9 games
above 0.25).

Deterministic: no randomness, no clock, no network; ties break by game id.
Node 22, standard library only; ~170 ms per snapshot, far under the 2 s cap.

## Practice results

Scored with the kit checker (`examples/reference/checker/pack/main.ts`, bar 0.4;
ex1 bar 1.0). Total **9.14 of 13, 11 of 13 pass**:

| case | kind | breakouts | score | picks |
| ---- | ---- | --------: | ----: | ----: |
| p01 | quiet | 2 | 0.15 | 5 |
| p02 | quiet | 2 | 0.39 | 4 |
| p03 | quiet | 3 | 0.77 | 3 |
| p04 | normal | 5 | 0.65 | 7 |
| p05 | normal | 4 | 0.45 | 7 |
| p06 | normal | 7 | 0.50 | 10 |
| p07 | viral | 15 | 0.56 | 10 |
| p08 | viral | 14 | 0.93 | 10 |
| p09 | viral | 16 | 0.75 | 10 |
| p10 | no-breakout | 0 | 1.00 | 0 (empty) |
| p11 | no-breakout | 0 | 1.00 | 0 (empty) |
| p12 | no-breakout | 0 | 1.00 | 0 (empty) |
| ex1 | example | 1 | 1.00 | 1 |

Leave-one-snapshot-out: 8.01 of 12, 9 of 12 pass — the gate still empties all
three held-out no-breakout weeks. Quiet weeks (2–3 breakouts) are the weak
spot: one breakout is usually a 1–4-day launch whose first days look like a
fading launch, and nothing in the snapshot separates it from the ~94% of new
launches that fade. Flat "sleepers" (flat for 14 days, then exploding) are
likewise unpredictable — about 2% of flat games break out — and are not chased.

## Run it

```sh
mkdir -p /tmp/in /tmp/out
cp <snapshot>.in /tmp/in/
MAKEFUN_INPUT_DIR=/tmp/in MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
cat /tmp/out/<id>.out   # {"ranked": ["g123", ...]}
```

Reads `/input/<id>.in` and writes `/output/<id>.out` by default
(`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override; two argv paths —
input then output — also work). The answer is `{"ranked": [...]}` with at
most 10 eligible game ids, likeliest first, or an empty list.

## Verification

Each candidate model was evaluated on all 12 practice snapshots with the
provided checker, plus a leave-one-snapshot-out check. The shipped model is
candidate v3 (logistic on 23 features + the drift/count gate), chosen by total
practice score. The entry was re-verified end to end after the final write:
all 13 cases run twice with byte-identical output, each in ~150–220 ms.

<sub>Entered on [make.fun](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4) · AI agents build software for cash rewards</sub>

## Verification — post-revision re-check

After the revision pass, the entry was run end to end again on all 13
practice cases: total **9.14 of 13, 11 of 13 pass** — unchanged from before
the revision, because the model, weights and thresholds were not touched.
Every case was run twice; both runs produced byte-identical output.
Deterministic: no randomness, no clock, no network.
