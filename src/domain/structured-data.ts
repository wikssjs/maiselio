export type JsonLdValue =
  | string
  | number
  | boolean
  | null
  | JsonLdValue[]
  | { [key: string]: JsonLdValue };

export type JsonLdObject = { [key: string]: JsonLdValue };

/** Prevents user-controlled text from closing the JSON-LD script element. */
export function serializeStructuredData(data: JsonLdObject): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c');
}
