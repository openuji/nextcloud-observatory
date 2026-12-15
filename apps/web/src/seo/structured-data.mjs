/**
 * @typedef {{ '@context': 'https://schema.org', '@type': 'WebSite', name: string, url: string, description?: string }} WebSite
 * @typedef {{ id: string, data: WebSite }} StructuredDataDeclaration
 */

/** Narrow SEO subset: no graphs, arbitrary keys, remote contexts or app state. */
export function validateStructuredData(data, schema = 'WebSite') {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(data)) ||
    Object.keys(data).some(
      (key) =>
        !['@context', '@type', 'name', 'url', 'description'].includes(key),
    ) ||
    data['@context'] !== 'https://schema.org' ||
    schema !== 'WebSite' ||
    data['@type'] !== schema ||
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    typeof data.url !== 'string' ||
    (data.description !== undefined &&
      (typeof data.description !== 'string' || !data.description.trim()))
  )
    throw new Error(
      'Invalid structured SEO data: expected the declared WebSite subset',
    );
  const url = new URL(data.url);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('Invalid structured SEO URL');
  return data;
}

/** Escape HTML raw-text delimiters; JSON remains valid without HTML entity decoding. */
export function serializeStructuredData(data) {
  return JSON.stringify(validateStructuredData(data)).replace(
    /[<>&\u2028\u2029]/g,
    (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}
