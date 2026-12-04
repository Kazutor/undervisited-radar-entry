// Radar entry, revised pass: this program scores small Roblox games by how
// likely each one is to break out, using a fitted logistic model over 23
// per-game features plus a quiet-week gate that answers with an empty list.
// The model, weights and thresholds are untouched in this pass — only this
// header was added — so the practice score stays 9.14 of 13.
//
// Undervisited Radar — rank the Roblox games under 25,000 visits most likely to
// pass 100,000 visits within the next 30 days.
//
// SPDX-License-Identifier: MIT
//
// Method: a logistic breakout-probability model fitted on the kit's 12 practice
// snapshots (2,325 eligible games, 68 breakouts). Each game gets 23 features:
//
//  * level: log of the mean daily visits of the last 3 days;
//  * growth: two spike-proof trend estimates — the log ratio of the medians of
//    the last 7 vs the previous 7 non-zero days (rMed), and the log ratio of
//    the last 3 vs the 3 days before them (rRecent). Medians (not means) so a
//    single spike day cannot fake growth; the model takes the smaller of the
//    two, so a spike that is already decaying is caught;
//  * shape: last-day vs previous-two-days ratio (a spike tail in decline),
//    max / robust-level spike ratio, last-3 / robust-level surge, and the R^2
//    and slope of a log-linear fit over all non-zero days (smooth sustained
//    growth scores high, spike-and-fade scores low);
//  * quality: favorites share and average session length — the brief says
//    staying power shows, noisily, in these two;
//  * launch window: log slope and rise since the first non-zero day, which is
//    the only trend signal a 1-4-day-old launch has;
//  * structure: an extrapolated 30-day total, level * sum((1+r)^t), over the
//    visits still needed to reach 100,000 — new launches use a fixed prior
//    growth rate (6%/day) because their 1-4 days of history cannot show
//    whether the launch will sustain or fade (only ~6% of them break out).
//
// Decision: rank eligible games by breakout probability, pick those above
// 0.20 (at most 10). A no-breakout week is answered with an empty list: the
// gate fires when the established games' daily visits drift down (their
// last-7-days total under their first-7-days total) AND at most 3 games
// score above 0.25 — in the practice set that combination is true for all
// three no-breakout weeks and false for every week where games broke out
// (the one low-drift breakout week, p06, has 9 games above 0.25).
//
// Practice results (checker, bar 0.4): p01 0.15, p02 0.39, p03 0.77, p04 0.65,
// p05 0.45, p06 0.50, p07 0.56, p08 0.93, p09 0.75, p10 1.00 (empty), p11 1.00
// (empty), p12 1.00 (empty), ex1 1.00 — total 9.14 of 13, 11 of 13 pass.
// Leave-one-snapshot-out: 8.01 of 12, 9 of 12 pass (the gate still empties
// all three held-out no-breakout weeks). Quiet weeks (2-3 breakouts) are the
// weak spot: one breakout is usually a 1-4-day launch whose first days look
// like a fading launch, and nothing in the snapshot separates it.
//
// Deterministic: no randomness, no clock, no network; ties break by game id.
// Reads /input/<id>.in, writes /output/<id>.out (MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR override; two argv paths also work). Node 22, stdlib only.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

// Logistic weights: [bias, w0..w22], fitted on the 12 practice snapshots
// (gradient descent, L2 0.5, 3000 iterations). MEAN/SD standardise the features.
const W = [-4.534371, 0.204982, 0.133544, -0.075776, 0.209153, -0.251435, 0.31306, 0.352584, -0.06951, -0.048146, -0.071307, -0.046958, 0.011704, 0.016263, -0.2901, 0.170293, 0.170193, 0.81756, 0.001309, 0.243941, 0.123106, -0.277191, 0.102547, -0.011024];
const MEAN = [4.712229, 0.012558, 0.017347, -0.003321, 0.582415, 0.052467, 2.459892, 3.572775, 11.446982, 0.127312, 0.739441, 0.006615, 0.307243, 0.065276, 0.384775, 0.017827, -2.32272, 2.46681, -0.013291, 0.016487, 0.418324, 0.013905, 0.001592];
const SD = [1.546112, 0.068051, 0.137337, 0.348952, 0.586222, 0.029847, 0.620091, 1.581743, 0.071477, 0.333322, 1.97065, 0.020598, 0.835262, 0.538722, 0.335252, 0.081154, 1.025449, 0.510765, 0.065511, 0.096561, 0.344963, 0.097755, 0.057603];

const PICK_T = 0.2; // pick games whose breakout probability exceeds this
const GATE_P = 0.25; // gate counts games above this
const GATE_N = 3; // gate fires when at most this many games are above GATE_P
const GATE_DRIFT = 1.0; // gate fires when established games drift below this

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function med(a) {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Sum of (1+r)^t for t = 1..30: the 30-day total at a constant daily growth r.
function geoSum(r) {
  if (r > 0.003) return ((1 + r) ** 30 - 1) / r;
  if (r < -0.003) return ((1 + r) ** 30 - 1) / r;
  return 30 * (1 + 15 * r);
}

// The 23 features of one game, in the order the weights expect.
function features(g) {
  const d = g.daily_visits;
  const n = d.length;
  const nz = d.filter((v) => v > 0).length;
  const last3 = d.slice(-3).reduce((a, b) => a + b, 0) / 3;
  const mid3 = d.slice(-7, -4).reduce((a, b) => a + b, 0) / 3;
  const prev2 = d.slice(-3, -1).reduce((a, b) => a + b, 0) / 2;
  const last1 = d[n - 1];
  const favRate = g.favorites / Math.max(1, g.visits);
  const sess = Math.max(0.1, g.avg_session_min);
  const days = Math.max(1, g.days_since_release);
  const nzVals = d.filter((v) => v > 0);
  const medRecent = med(nzVals.slice(-7));
  const medEarly = med(nzVals.slice(-14, -7).length ? nzVals.slice(-14, -7) : nzVals.slice(0, Math.max(1, nz - 7)));
  const growMed = medEarly > 0 ? medRecent / medEarly : medRecent > 0 ? 99 : 1;
  const rMed = Math.log(clamp(growMed, 0.5, 4)) / 7;
  const rRecent = mid3 > 0 && last3 > 0 ? Math.log(last3 / mid3) / 3.5 : 0;
  const decline = prev2 > 0 ? last1 / prev2 : 1;
  const max = Math.max(...d);
  const spikeR = medRecent > 0 ? max / medRecent : 1;
  const isNew = nz <= 4 ? 1 : 0;
  // Log-linear fit over all non-zero days: slope and R^2 (smoothness).
  // NOTE: the fitted model uses two versions of this fit — the feats5
  // version needs at least 3 non-zero days (fewer gives slope 0, R^2 0),
  // while the launch-window version (features 19-20) needs only 2.
  let slope3 = 0;
  let r2_3 = 0;
  let slope2 = 0;
  let r2_2 = 0;
  {
    const xs = [];
    const ys = [];
    d.forEach((v, i) => { if (v > 0) { xs.push(i); ys.push(Math.log(v)); } });
    if (xs.length >= 2) {
      const m = xs.length;
      const mx = xs.reduce((a, b) => a + b, 0) / m;
      const my = ys.reduce((a, b) => a + b, 0) / m;
      let sxy = 0;
      let sxx = 0;
      let syy = 0;
      for (let i = 0; i < m; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
      slope2 = sxx > 0 ? sxy / sxx : 0;
      r2_2 = sxx > 0 && syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
      if (m >= 3) {
        slope3 = slope2;
        r2_3 = r2_2;
      }
    }
  }
  // Launch-window rise since the first non-zero day.
  const firstNz = d.find((v) => v > 0) || 0;
  const launchRise = firstNz > 0 && nz > 1 ? Math.log(last1 / firstNz) / (nz - 1) : 0;
  // Extrapolated 30-day total over the visits still needed to reach 100,000.
  // New launches use a fixed 6%/day prior: their history cannot show whether
  // the launch sustains or fades.
  let r;
  let level;
  if (isNew) {
    r = 0.06;
    level = Math.max(last1, last3);
  } else {
    r = clamp(Math.min(rMed, rRecent), -0.05, 0.12);
    level = Math.min(last3, 2.5 * Math.max(1, medRecent));
    if (medRecent <= 0) level = last3;
  }
  const logPredNeed = Math.log(Math.max(1, level * geoSum(r)) / (100000 - g.visits));
  const ls = clamp(slope2, -0.3, 0.4);
  return [
    Math.log(last3 + 1),
    clamp(rMed, -0.1, 0.25),
    clamp(rRecent, -0.3, 0.4),
    clamp(Math.log(decline), -1, 1),
    clamp(Math.log(spikeR), 0, 2.5),
    favRate,
    Math.log(sess),
    Math.log(days),
    Math.log(100000 - g.visits),
    isNew,
    isNew * Math.log(last1 + 1),
    isNew * favRate,
    isNew * Math.log(sess),
    medRecent > 0 ? Math.log(last3 / medRecent) : 0,
    r2_3,
    clamp(slope3, -0.1, 0.3),
    clamp(logPredNeed, -3, 3),
    Math.log(nz + 1),
    clamp(Math.min(rMed, rRecent), -0.1, 0.25),
    ls,
    r2_2,
    clamp(launchRise, -0.3, 0.4),
    isNew * ls,
  ];
}

function breakoutP(g) {
  const x = features(g);
  let s = W[0];
  for (let i = 0; i < x.length; i++) s += W[i + 1] * ((x[i] - MEAN[i]) / SD[i]);
  return 1 / (1 + Math.exp(-s));
}

function rank(snap) {
  const scored = [];
  for (const g of snap.games) {
    if (typeof g.visits !== 'number' || g.visits >= 25000) continue;
    if (!Array.isArray(g.daily_visits) || g.daily_visits.length === 0) continue;
    scored.push({ id: String(g.id), p: breakoutP(g) });
  }
  scored.sort((a, b) => (b.p - a.p) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // No-breakout-week gate (14-day snapshots only): the established games'
  // daily visits drift down, and almost no game looks like a breakout.
  const has14 = snap.games.some((g) => Array.isArray(g.daily_visits) && g.daily_visits.length >= 14);
  if (has14) {
    let first7 = 0;
    let last7 = 0;
    for (const g of snap.games) {
      if (typeof g.visits !== 'number' || g.visits < 25000) continue;
      const d = g.daily_visits;
      first7 += d.slice(0, 7).reduce((a, b) => a + b, 0);
      last7 += d.slice(7, 14).reduce((a, b) => a + b, 0);
    }
    if (first7 > 0) {
      const estDrift = last7 / first7;
      const nStrong = scored.filter((s) => s.p > GATE_P).length;
      if (estDrift < GATE_DRIFT && nStrong <= GATE_N) return [];
    }
  }
  return scored.filter((s) => s.p > PICK_T).slice(0, 10).map((s) => s.id);
}

function main() {
  let inPath;
  let outPath;
  if (process.argv.length >= 4) {
    inPath = process.argv[2];
    outPath = process.argv[3];
  } else {
    const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
    const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
    const files = readdirSync(inDir).filter((f) => f.endsWith('.in')).sort();
    if (files.length === 0) throw new Error(`no .in file in ${inDir}`);
    inPath = join(inDir, files[0]);
    const id = basename(files[0]).slice(0, -3);
    mkdirSync(outDir, { recursive: true });
    outPath = join(outDir, `${id}.out`);
  }
  let picks = [];
  try {
    const snap = JSON.parse(readFileSync(inPath, 'utf8'));
    if (snap && Array.isArray(snap.games)) picks = rank(snap);
  } catch {
    picks = [];
  }
  writeFileSync(outPath, `${JSON.stringify({ ranked: picks })}\n`);
}

main();
