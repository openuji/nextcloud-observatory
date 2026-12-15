import { it, expect } from 'vitest';
import { parse, serialize } from 'parse5';
import {
  serializeStructuredData,
  validateStructuredData,
} from '../../src/seo/structured-data.mjs';

const data = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Example',
  url: 'https://example.test/',
};
it('escapes script termination and HTML delimiters without changing the JSON data', () => {
  const hostile = {
    ...data,
    name: '</sCrIpT><script>alert(1)</script><!-- & > \u2028 \u2029',
  };
  const serialized = serializeStructuredData(hostile);
  expect(serialized).not.toMatch(/[<>&\u2028\u2029]/);
  expect(JSON.parse(serialized)).toEqual(hostile);
  const document = parse(
    `<html><head><script type="application/ld+json">${serialized}</script></head></html>`,
  );
  expect(serialize(document).match(/<script\b/g)).toHaveLength(1);
});
it.each([
  { ...data, '@context': 'https://evil.test/context' },
  { ...data, '@type': 'AppState' },
  { ...data, state: { authenticated: true } },
  { ...data, name: '' },
  { ...data, url: 'javascript:alert(1)' },
  { ...data, url: 'https://user:password@example.test/' },
  { ...data, url: '/relative' },
  { ...data, description: 123 },
  [data],
  { '@graph': [data] },
  Object.assign(Object.create({ toJSON: () => ({ state: true }) }), data),
])('rejects data outside the declared SEO subset %#', (invalid) => {
  expect(() => validateStructuredData(invalid)).toThrow();
});
