/**
 * Maldives mobile number utilities.
 * Canonical DB format: 7 local digits starting with 7 or 9 (e.g., "7780123").
 * Display format: "+960 778-0123".
 */

export function normalizeMaldivesPhone(raw: string): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.startsWith("960") && digits.length >= 10) {
    return digits.slice(3, 10);
  }
  return digits.slice(0, 7);
}

export function isValidMaldivesPhone(raw: string): boolean {
  const local = normalizeMaldivesPhone(raw);
  return /^[79]\d{6}$/.test(local);
}

export function formatMaldivesPhone(raw: string): string {
  const local = normalizeMaldivesPhone(raw);
  if (local.length <= 3) return local;
  return `${local.slice(0, 3)}-${local.slice(3, 7)}`;
}

export function displayMaldivesPhone(raw: string): string {
  const local = normalizeMaldivesPhone(raw);
  if (!local) return "";
  return `+960 ${formatMaldivesPhone(local)}`;
}
