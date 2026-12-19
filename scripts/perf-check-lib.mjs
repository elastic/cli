/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

// Pure decision helpers for the A/B perf gate, split out so the statistical
// boundary and retry logic can be unit tested without invoking hyperfine.

/** Relative measurement noise of one hyperfine result: stddev as a fraction of the mean. */
export function relNoise (result) {
  return result.stddev / result.mean
}

/**
 * True if any sample is noisier than `threshold` (relative stddev), meaning the
 * A/B comparison should re-run the command once before trusting it.
 */
export function isNoisy (results, threshold) {
  return results.some((r) => relNoise(r) > threshold)
}

/**
 * Decide whether `pr` is confidently slower than `base`. Returns true only when
 * the slowdown exceeds `regressionPct` AND clears `confidenceK` combined
 * standard deviations, so a lone noisy spike cannot trip the gate. `pr` is the
 * numerator: callers must pass the PR result first and the base result second.
 */
export function isRegression (pr, base, { regressionPct, confidenceK }) {
  const ratio = pr.mean / base.mean
  // Combined relative noise of the ratio; independent errors add in quadrature.
  const combinedRel = Math.hypot(relNoise(pr), relNoise(base))
  return (ratio - confidenceK * combinedRel) > (1 + regressionPct)
}

/**
 * Normalizes hyperfine `--export-json` output to `[{ command, mean, stddev }]` (seconds).
 * hyperfine 2.x moved the wall-clock stats from each result's top level into
 * `summary.time_wall_clock`, so the shape is chosen from `hyperfine --version`.
 * Throws on an unknown version or a missing mean rather than comparing NaNs.
 */
export function parseHyperfineResults (versionText, doc) {
  const major = Number(/^hyperfine (\d+)\./.exec(versionText.trim())?.[1])
  if (major !== 1 && major !== 2) throw new Error(`unsupported hyperfine version: ${versionText.trim()}`)
  return doc.results.map((r) => {
    const stats = major === 1 ? r : r.summary?.time_wall_clock
    if (!Number.isFinite(stats?.mean)) throw new Error(`hyperfine result for '${r.command}' has no numeric mean`)
    return { command: r.command, mean: stats.mean, stddev: stats.stddev }
  })
}
