export type GscRow = {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type GscSite = {
  domain: string;
  propertyUrl: string;
  group: string;
  rows: GscRow[];
};

export type GscExport = {
  generatedAt: string;
  startDate: string;
  endDate: string;
  requestedDays: number;
  partialDataWarning: string | null;
  sites: GscSite[];
};

const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} must be a non-empty string.`);
  return value;
}

function requiredHttpUrl(value: unknown, label: string): string {
  const url = requiredString(value, label);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('unsupported protocol');
  } catch {
    throw new Error(`${label} must be an HTTP(S) URL.`);
  }
  return url;
}

function isoTimestamp(value: unknown, label: string): string {
  const timestamp = requiredString(value, label);
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
    timestamp,
  );
  if (!match || Number.isNaN(Date.parse(timestamp))) throw new Error(`${label} must be a valid ISO timestamp.`);
  isoDate(match[1], label);
  return timestamp;
}

function isoDate(value: unknown, label: string): string {
  const date = requiredString(value, label);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date) {
    throw new Error(`${label} must be a valid ISO date.`);
  }
  return date;
}

function finiteNumber(value: unknown, label: string, minimum: number, maximum = Number.POSITIVE_INFINITY): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new Error(`${label} must be a finite number from ${minimum} to ${maximum}.`);
  }
  return value;
}

function normalizeRow(value: unknown, label: string): GscRow {
  const row = record(value, label);
  const clicks = finiteNumber(row.clicks, `${label} clicks`, 0);
  const impressions = finiteNumber(row.impressions, `${label} impressions`, 0);
  if (!Number.isInteger(clicks) || !Number.isInteger(impressions)) {
    throw new Error(`${label} clicks and impressions must be integers.`);
  }
  return {
    query: requiredString(row.query, `${label} query`),
    page: requiredHttpUrl(row.page, `${label} page`),
    clicks,
    impressions,
    ctr: finiteNumber(row.ctr, `${label} ctr`, 0, 1),
    position: finiteNumber(row.position, `${label} position`, 0),
  };
}

function normalizeSite(value: unknown, index: number): GscSite {
  const label = `GSC site ${index}`;
  const site = record(value, label);
  const domain = requiredString(site.domain, `${label} domain`).toLowerCase();
  if (!domainPattern.test(domain)) throw new Error(`${label} domain is invalid: ${domain}.`);
  if (!Array.isArray(site.rows)) throw new Error(`${label} rows must be an array.`);
  return {
    domain,
    propertyUrl: requiredString(site.propertyUrl, `${label} propertyUrl`),
    group: requiredString(site.group, `${label} group`),
    rows: site.rows.map((row, rowIndex) => normalizeRow(row, `${label} row ${rowIndex}`)),
  };
}

export function normalizeGscExport(input: unknown): GscExport {
  const source = record(input, 'GSC export');
  const generatedAt = isoTimestamp(source.generatedAt, 'GSC export generatedAt');
  const startDate = isoDate(source.startDate, 'GSC export startDate');
  const endDate = isoDate(source.endDate, 'GSC export endDate');
  if (startDate > endDate) throw new Error('GSC export startDate must not be after endDate.');
  const requestedDays = finiteNumber(source.requestedDays, 'GSC export requestedDays', 1);
  if (!Number.isInteger(requestedDays)) throw new Error('GSC export requestedDays must be an integer.');
  if (source.partialDataWarning !== null && typeof source.partialDataWarning !== 'string') {
    throw new Error('GSC export partialDataWarning must be a string or null.');
  }
  if (!Array.isArray(source.sites)) throw new Error('GSC export sites must be an array.');

  return {
    generatedAt,
    startDate,
    endDate,
    requestedDays,
    partialDataWarning: source.partialDataWarning,
    sites: source.sites.map(normalizeSite),
  };
}
