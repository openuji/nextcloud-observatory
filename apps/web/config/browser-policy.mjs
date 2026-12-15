/**
 * @typedef {{ id: string, source: string, modules: string[], routes: string[] }} BrowserEntry
 * @typedef {{ id: string, schema: string, routes: string[] }} JsonLdPolicy
 * @typedef {{ entries: BrowserEntry[], jsonLd: JsonLdPolicy[], emptyDocuments: string[] }} BrowserPolicy
 */

/**
 * Exact source IDs, not generated filenames or substring/glob approvals.
 * Unlisted routes may contain static content, but get no scripts or JSON-LD.
 * Every listed route must exist and contain exactly its declared scripts/data.
 * @type {Record<'site' | 'fixtures', BrowserPolicy>}
 */
export const browserPolicies = {
  site: {
    entries: [],
    jsonLd: [],
    emptyDocuments: ['/'],
  },
  fixtures: {
    entries: [
      {
        id: 'disclosure',
        source:
          'tests/site/pages/enhanced.astro?astro&type=script&index=0&lang.ts',
        modules: [
          'tests/site/pages/enhanced.astro?astro&type=script&index=0&lang.ts',
          'src/components/Disclosure/Disclosure.behavior.ts',
        ],
        routes: ['/enhanced/'],
      },
    ],
    jsonLd: [{ id: 'fixture-website', schema: 'WebSite', routes: ['/seo/'] }],
    emptyDocuments: [],
  },
};

/** @type {BrowserPolicy} */
export const noBrowserCode = { entries: [], jsonLd: [], emptyDocuments: [] };

export function browserPolicy(name) {
  if (!Object.hasOwn(browserPolicies, name))
    throw new Error(`Unknown browser policy ${name}`);
  return browserPolicies[name];
}

export function isFrameworkClientModule(id) {
  return /(?:^|\/)(?:vue|@vue\/[^/]+|@astrojs\/vue(?:-renderer)?|vue-router|pinia)(?:\/|$)|(?:^|\/)astro\/(?:dist\/)?runtime\/client(?:\/|$)/.test(
    id,
  );
}

/** Reject ambiguous declarations early rather than silently broadening them. */
export function validateBrowserPolicy(policy) {
  const fail = (message) => {
    throw new Error(`Invalid browser policy: ${message}`);
  };
  const keys = (value, allowed) => {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).some((key) => !allowed.includes(key))
    )
      fail('unknown field or shape');
  };
  const unique = (values) =>
    Array.isArray(values) &&
    values.every((value) => typeof value === 'string' && value.length > 0) &&
    new Set(values).size === values.length;
  const routes = (values) => {
    if (
      !unique(values) ||
      !values.length ||
      values.some(
        (value) =>
          !value.startsWith('/') ||
          /[?#\\*]/.test(value) ||
          new URL(value, 'https://policy.invalid').pathname !== value ||
          value.includes('//'),
      )
    )
      fail('routes must be exact canonical paths');
  };
  keys(policy, ['entries', 'jsonLd', 'emptyDocuments']);
  if (
    !Array.isArray(policy.entries) ||
    !Array.isArray(policy.jsonLd) ||
    !unique(policy.emptyDocuments)
  )
    fail('missing declaration arrays');
  if (policy.emptyDocuments.length) routes(policy.emptyDocuments);
  const ids = new Set();
  const sources = new Set();
  for (const entry of policy.entries) {
    keys(entry, ['id', 'source', 'modules', 'routes']);
    if (
      typeof entry.id !== 'string' ||
      !/^[a-z][a-z0-9-]*$/.test(entry.id) ||
      ids.has(entry.id) ||
      typeof entry.source !== 'string' ||
      sources.has(entry.source)
    )
      fail('duplicate or invalid entry identity');
    ids.add(entry.id);
    sources.add(entry.source);
    routes(entry.routes);
    if (
      !unique(entry.modules) ||
      !entry.modules.includes(entry.source) ||
      entry.modules.some(
        (id) =>
          id.startsWith('/') ||
          id.includes('\\') ||
          id.includes('*') ||
          isFrameworkClientModule(id),
      )
    )
      fail(
        'modules must be exact non-framework source IDs including their entry',
      );
  }
  for (const declaration of policy.jsonLd) {
    keys(declaration, ['id', 'schema', 'routes']);
    if (
      typeof declaration.id !== 'string' ||
      !/^[a-z][a-z0-9-]*$/.test(declaration.id) ||
      ids.has(declaration.id) ||
      declaration.schema !== 'WebSite'
    )
      fail('duplicate identity or unsupported SEO schema');
    ids.add(declaration.id);
    routes(declaration.routes);
  }
  return policy;
}
