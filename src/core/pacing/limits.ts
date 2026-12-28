/**
 * The account protection rules of docs/spec.md, section 6. No setting can go
 * beyond them.
 */
export const LIMITS = {
  /** Measured from the end of one API request to the start of the next. */
  leastApiIntervalMs: 1_000,
  /** Measured from the start of one download to the start of the next. */
  leastDownloadIntervalMs: 500,
  /** Shortest wait after any failure. */
  cooldownMs: 5 * 60_000,
  attempts: 5,
  parallelDownloads: 3,

  apiTimeoutMs: 60_000,
  /** Longer than the timeout even when a hidden tab delays its timers. */
  permitLifeMs: 3 * 60_000,
  /** A saving tab that stays silent this long is considered gone. */
  heartbeatLifeMs: 60_000,
} as const;

/** The intervals in use until the user changes them. */
export const USUAL = {
  apiIntervalMs: 3_000,
  downloadIntervalMs: 1_000,
} as const;

export function apiInterval(wantedMs: number, random: number): number {
  return lengthen(Math.max(wantedMs, LIMITS.leastApiIntervalMs), random);
}

export function downloadInterval(wantedMs: number, random: number): number {
  return lengthen(Math.max(wantedMs, LIMITS.leastDownloadIntervalMs), random);
}

/** Adds up to half of the interval. Randomness only ever lengthens a wait. */
function lengthen(baseMs: number, random: number): number {
  return Math.ceil(baseMs * (1 + 0.5 * random));
}

export function cooldown(random: number): number {
  return Math.ceil(LIMITS.cooldownMs * (1 + 0.1 * random));
}

/**
 * Waits are stored as points in time. If the clock was set back, a stored time
 * could lie days ahead, so it is limited to the longest wait we ever ask for.
 */
export function withinReach(at: number, now: number): number {
  return Math.min(at, now + cooldown(1));
}
