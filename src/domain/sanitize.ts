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
  /(?:[ \t]*\[[ \t]*\d+[ \t]*\])+/g,
];

export type SanitizedJsonValue =
  | string
  | number
  | boolean
  | null
  | SanitizedJsonValue[]
  | { [key: string]: SanitizedJsonValue };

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

function sanitizeValue(value: unknown): SanitizedJsonValue {
  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }

  if (value !== null && typeof value === 'object') {
    const sanitized: { [key: string]: SanitizedJsonValue } = {};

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
export function sanitizeImportedContent(value: unknown): SanitizedJsonValue {
  return sanitizeValue(value);
}

/**
 * Removes only legacy Empire implementation artifacts from content intended for
 * display. It deliberately leaves ordinary prose, Markdown, and source labels
 * untouched.
 */
export function sanitizeVisibleContent(value: unknown): SanitizedJsonValue {
  return sanitizeImportedContent(value);
}
