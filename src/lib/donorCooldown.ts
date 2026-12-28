/**
 * 90-day post-donation cooldown helpers.
 *
 * All date math is done on calendar dates in Maldives time (UTC+5), using
 * date-only strings (YYYY-MM-DD) so there are no off-by-one UTC errors.
 */

export const DONATION_COOLDOWN_DAYS = 90;

export interface CooldownDonorLike {
  availability_status?: string | null;
  is_available?: boolean | null;
  last_donation_date?: string | null;
  available_date?: string | null;
  unavailable_reason?: string | null;
}

export type DonorDisplayStatus = "available" | "cooldown" | "reserved" | "unavailable";

export interface CooldownInfo {
  inCooldown: boolean;
  /** Whole days until the donor is eligible again (0 when not in cooldown). */
  daysLeft: number;
  /** Eligible date as YYYY-MM-DD, or null when unknown. */
  eligibleDate: string | null;
  /** Days since the last donation, or null when unknown. */
  daysSince: number | null;
  /** 0–100 progress through the 90-day recovery window. */
  progressPct: number;
}

const DAY_MS = 86_400_000;

/** Today's calendar date in Maldives (UTC+5) as YYYY-MM-DD. */
export function maldivesToday(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Indian/Maldives",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Parse a YYYY-MM-DD (or ISO timestamp starting with it) into a UTC-midnight day number. */
function dayNumber(value?: string | null): number | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
  if (!m) {
    const t = new Date(value).getTime();
    if (Number.isNaN(t)) return null;
    return dayNumber(maldivesToday(new Date(t)));
  }
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

function fromDayNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** Add whole days to a YYYY-MM-DD date. */
export function addDaysISO(value: string, days: number): string | null {
  const n = dayNumber(value);
  return n === null ? null : fromDayNumber(n + days);
}

/** Calendar days from `from` to `to` (positive when `to` is later). */
export function daysBetweenISO(from: string, to: string): number | null {
  const a = dayNumber(from);
  const b = dayNumber(to);
  return a === null || b === null ? null : b - a;
}

/** Format a YYYY-MM-DD date as e.g. "Feb 22" (or "Feb 22, 2027" with year). */
export function formatDateShort(value?: string | null, withYear = false): string {
  const n = dayNumber(value);
  if (n === null) return "";
  const d = new Date(n * DAY_MS);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

/** Compute the 90-day post-donation cooldown state for a donor. */
export function getCooldownInfo(donor: CooldownDonorLike, today: string = maldivesToday()): CooldownInfo {
  const none: CooldownInfo = { inCooldown: false, daysLeft: 0, eligibleDate: null, daysSince: null, progressPct: 100 };

  const last = donor.last_donation_date ? String(donor.last_donation_date).slice(0, 10) : null;
  const daysSince = last ? daysBetweenISO(last, today) : null;

  // 1) Donated fewer than 90 days ago.
  if (last && daysSince !== null && daysSince < DONATION_COOLDOWN_DAYS) {
    const eligibleDate = addDaysISO(last, DONATION_COOLDOWN_DAYS);
    const daysLeft = Math.max(1, DONATION_COOLDOWN_DAYS - Math.max(0, daysSince));
    const progressPct = Math.min(100, Math.max(0, Math.round(((DONATION_COOLDOWN_DAYS - daysLeft) / DONATION_COOLDOWN_DAYS) * 100)));
    return { inCooldown: true, daysLeft, eligibleDate, daysSince, progressPct };
  }

  // 2) Flagged donation_cooldown with a future available_date.
  if (donor.unavailable_reason === "donation_cooldown" && donor.available_date) {
    const avail = String(donor.available_date).slice(0, 10);
    const left = daysBetweenISO(today, avail);
    if (left !== null && left > 0) {
      const daysLeft = Math.min(DONATION_COOLDOWN_DAYS, left);
      const progressPct = Math.min(100, Math.max(0, Math.round(((DONATION_COOLDOWN_DAYS - daysLeft) / DONATION_COOLDOWN_DAYS) * 100)));
      return { inCooldown: true, daysLeft, eligibleDate: avail, daysSince, progressPct };
    }
  }

  return { ...none, daysSince };
}

/**
 * Display status used across donor lists.
 * Reserved stays distinct; cooldown donors (stored as unavailable + donation_cooldown)
 * are separated from generic Unavailable donors.
 */
export function getDonorDisplayStatus(donor: CooldownDonorLike, today: string = maldivesToday()): DonorDisplayStatus {
  const status = donor.availability_status || "";
  if (status === "reserved") return "reserved";
  if (getCooldownInfo(donor, today).inCooldown) return "cooldown";
  if (status === "unavailable") return "unavailable";
  if (status === "available" || donor.is_available) return "available";
  if (status === "available_soon") {
    // Legacy "available_soon" without an active cooldown window.
    const avail = donor.available_date ? String(donor.available_date).slice(0, 10) : null;
    const left = avail ? daysBetweenISO(today, avail) : null;
    return left !== null && left > 0 ? "cooldown" : "available";
  }
  return "unavailable";
}
