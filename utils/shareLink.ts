const SHARE_PARAM = 'share';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MAX_SHARED_RECIPIENTS = 20;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const normalized = normalizeEmail(value);
  return normalized.length > 0 && normalized.length <= 254 && EMAIL_PATTERN.test(normalized);
}

export function normalizeRecipients(emails: string[], ownerEmail: string): string[] {
  const owner = normalizeEmail(ownerEmail);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of emails) {
    const email = normalizeEmail(raw);
    if (!isValidEmail(email) || email === owner || seen.has(email)) continue;
    seen.add(email);
    result.push(email);
    if (result.length >= MAX_SHARED_RECIPIENTS) break;
  }
  return result;
}

export function readShareIdFromUrl(search = window.location.search): string | null {
  const raw = new URLSearchParams(search).get(SHARE_PARAM)?.trim();
  if (!raw || raw.includes('/') || raw.length > 128) return null;
  return raw;
}

export function buildShareUrl(shareId: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set(SHARE_PARAM, shareId);
  return url.toString();
}

export function setShareIdInUrl(shareId: string | null): void {
  const url = new URL(window.location.href);
  if (shareId) url.searchParams.set(SHARE_PARAM, shareId);
  else url.searchParams.delete(SHARE_PARAM);
  if (url.toString() !== window.location.href) {
    window.history.replaceState(null, '', url);
  }
}
