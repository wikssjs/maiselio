const technicalFieldNames = new Set([
  'source_id',
  'source_ids',
  'source_hash',
  'source_hashes',
  'checklist',
]);

const knownArtifactPatterns = [
  /\bsource_ids:\[statscan\]/g,
  /\bchecklist:\[ \]/g,
  /\[soumissionrenovation-6e3daa7c\]/g,
];

function isEmptyTechnicalValue(value: unknown): boolean {
  return (
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === 'object' && value !== null && Object.keys(value).length === 0)
  );
}

function sanitizeString(value: string): string {
  let sanitized = value;

  for (const pattern of knownArtifactPatterns) {
    sanitized = sanitized.replace(pattern, '');
  }

  return sanitized === value ? value : sanitized.replace(/[ \t]{2,}/g, ' ').trim();
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeValue).filter((item) => item !== null);
  }

  if (value !== null && typeof value === 'object') {
    const sanitized: Record<string, unknown> = {};

    for (const [key, child] of Object.entries(value)) {
      if (technicalFieldNames.has(key.toLowerCase()) && isEmptyTechnicalValue(child)) {
        continue;
      }

      sanitized[key] = sanitizeValue(child);
    }

    return sanitized;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  return null;
}

/** Preserves the JSON shape required by the on-disk importer. */
export function sanitizeImportedContent(value: unknown): unknown {
  return sanitizeValue(value);
}

/**
 * Removes only legacy Empire implementation artifacts from content intended for
 * display. It deliberately leaves ordinary prose, Markdown, and source labels
 * untouched.
 */
export function sanitizeVisibleContent(value: unknown): string | string[] | Record<string, unknown> | null {
  const sanitized = sanitizeImportedContent(value);

  if (typeof sanitized === 'string' || sanitized === null) {
    return sanitized;
  }

  if (Array.isArray(sanitized)) {
    return sanitized.filter((item): item is string => typeof item === 'string');
  }

  if (typeof sanitized === 'object') {
    return sanitized as Record<string, unknown>;
  }

  return null;
}
