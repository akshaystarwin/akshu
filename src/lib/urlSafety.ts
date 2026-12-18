/**
 * Shared URL validation helpers to safely render links and images loaded
 * from user input or external Google Sheets cells.
 */
export function sanitizeExternalHttpUrl(raw: string | undefined | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Allows either safe http/https URLs or root-relative local asset paths (e.g. "/src/assets/...").
 */
export function sanitizeImageUrl(raw: string | undefined | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return sanitizeExternalHttpUrl(trimmed);
}

/**
 * Validates that a spreadsheet ID contains only safe Google Sheet identifier characters.
 */
export function sanitizeSpreadsheetId(raw: string | undefined | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  return /^[a-zA-Z0-9-_]{10,}$/.test(trimmed) ? trimmed : null;
}
