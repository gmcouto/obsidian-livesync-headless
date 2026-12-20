/**
 * Offline mass-deletion guard.
 *
 * Upstream compatibility (obsidian-livesync@1.0.57, Commonlib #78 / upstream
 * PR #1428): when too many previously tracked files are missing from the
 * local vault at start-up, the upstream CLI `daemon` and `mirror` commands
 * stop before recording those deletions, because a partly-available vault
 * (a restore in progress, an unmounted share) must not masquerade as a mass
 * deletion and propagate to the remote.
 *
 * Upstream rule: the limit is ten files or 10% of tracked files rounded up,
 * whichever is greater. At or below the limit, deletions may be recorded
 * without asking. Above it, the run fails closed and the operator must
 * explicitly acknowledge (upstream: `--ignore-offline-deletion-limit`).
 */

/** Minimum absolute number of missing tracked files tolerated at start-up. */
export const OFFLINE_DELETION_LIMIT_MINIMUM = 10;

/** Fraction of tracked files tolerated as missing at start-up (10%, rounded up). */
export const OFFLINE_DELETION_LIMIT_FRACTION = 0.1;

export function offlineDeletionLimit(trackedFileCount: number): number {
  if (trackedFileCount <= 0) {
    return OFFLINE_DELETION_LIMIT_MINIMUM;
  }
  return Math.max(
    OFFLINE_DELETION_LIMIT_MINIMUM,
    Math.ceil(trackedFileCount * OFFLINE_DELETION_LIMIT_FRACTION)
  );
}

export interface OfflineDeletionCheck {
  /** true when the run must stop instead of recording the deletions. */
  readonly exceeded: boolean;
  readonly missingCount: number;
  readonly trackedCount: number;
  readonly limit: number;
  /** First missing paths (bounded sample for diagnostics; upstream lists the first ten). */
  readonly sample: readonly string[];
}

/**
 * Compare tracked (provenance) paths with the paths found in the local vault
 * and decide whether start-up must stop before recording deletions.
 * `vaultPaths` is the set of vault-relative paths present in the local vault.
 */
export function assessOfflineDeletions(
  trackedPaths: readonly string[],
  vaultPaths: ReadonlySet<string>,
  sampleSize = 10
): OfflineDeletionCheck {
  const missing: string[] = [];
  for (const tracked of trackedPaths) {
    if (!vaultPaths.has(tracked)) {
      missing.push(tracked);
    }
  }
  const limit = offlineDeletionLimit(trackedPaths.length);
  return {
    exceeded: missing.length > limit,
    missingCount: missing.length,
    trackedCount: trackedPaths.length,
    limit,
    sample: missing.slice(0, sampleSize),
  };
}
