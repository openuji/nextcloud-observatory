// WebDAV seed/reset and integrity checks adapted from nextcloud-focus-check 3810422fc7abac96aa34a1c24e83bc4c9713d497.
// Only the disposable loopback installation and its non-admin focus account are supported.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineEnvironmentPlugin, knownOptions, requiredString } from '@journey-mesh/plugin';

function fixtureSession(user, password) {
  const auth = 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
  const MTIME = 1767225600 // 2026-01-01T00:00:00Z
  const DESTRUCTIVE_DIR = 'Projects/focus-fixtures'
  
  const fixturesDir = fileURLToPath(new URL('./fixtures/', import.meta.url))
  function walk(dir) {
  	return readdirSync(dir).filter(n => n !== '.DS_Store').sort().flatMap(name => {
  		const p = join(dir, name)
  		const rel = relative(fixturesDir, p).split(sep).join('/')
  		return statSync(p).isDirectory() ? [{ rel, dir: true }, ...walk(p)] : [{ rel, dir: false, path: p }]
  	})
  }
  const entries = walk(fixturesDir)
  const enc = rel => rel.split('/').map(encodeURIComponent).join('/')
  const sha256 = buf => createHash('sha256').update(buf).digest('hex')
  const PROPPATCH_MTIME = `<?xml version="1.0"?><d:propertyupdate xmlns:d="DAV:"><d:set><d:prop><d:lastmodified>${MTIME}</d:lastmodified></d:prop></d:set></d:propertyupdate>`
  const PROPFIND = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/><d:resourcetype/></d:prop></d:propfind>'
  
  async function req(base, method, path, init = {}) {
  	return fetch(`${base}${path}`, { method, signal: AbortSignal.timeout(30_000), ...init, headers: { Authorization: auth, ...init.headers } })
  }
  const files = rel => `/remote.php/dav/files/${user}/${enc(rel)}`
  const TRASH = `/remote.php/dav/trashbin/${user}/trash`
  
  async function list(base, path) {
  	const r = await req(base, 'PROPFIND', path, { headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: PROPFIND })
  	if (r.status !== 207) return { status: r.status, items: null }
  	const xml = await r.text()
  	const self = decodeURIComponent(new URL(`${base}${path}`).pathname).replace(/\/?$/, '/')
  	const items = [...xml.matchAll(/<d:href>([^<]+)<\/d:href>/g)].map(m => decodeURIComponent(m[1]))
  		.filter(h => h.replace(/\/?$/, '/') !== self).map(h => h.slice(self.length)).sort()
  	return { status: r.status, items }
  }
  
  async function upload(base, subset, log) {
  	for (const e of subset) {
  		if (e.dir) {
  			const r = await req(base, 'MKCOL', files(e.rel))
  			if (![201, 405].includes(r.status)) throw new Error(`MKCOL ${e.rel}: ${r.status}`)
  			log.push(`MKCOL ${e.rel} ${r.status}`)
  		} else {
  			const r = await req(base, 'PUT', files(e.rel), { body: readFileSync(e.path), headers: { 'X-OC-Mtime': String(MTIME) } })
  			if (![201, 204].includes(r.status)) throw new Error(`PUT ${e.rel}: ${r.status}`)
  			log.push(`PUT ${e.rel} ${r.status}`)
  		}
  	}
  }
  
  // Folder mtimes are bumped by uploads and deletions; set them back last, deepest first.
  async function fixFolderMtimes(base, dirs, log) {
  	for (const rel of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length)) {
  		const r = await req(base, 'PROPPATCH', files(rel), { body: PROPPATCH_MTIME, headers: { 'Content-Type': 'application/xml' } })
  		log.push(`PROPPATCH ${rel} ${r.status}`)
  	}
  }
  
  // Expected listings, from fixtures/ itself.
  const expectedRoot = [...new Set(entries.map(e => e.rel.split('/')[0]))].map(n => entries.find(e => e.rel === n).dir ? `${n}/` : n).sort()
  const childrenOf = dir => entries.filter(e => e.rel.startsWith(`${dir}/`) && !e.rel.slice(dir.length + 1).includes('/'))
  	.map(e => e.rel.slice(dir.length + 1) + (e.dir ? '/' : '')).sort()
  const destructiveDirs = [DESTRUCTIVE_DIR, ...entries.filter(e => e.dir && e.rel.startsWith(`${DESTRUCTIVE_DIR}/`)).map(e => e.rel)]
  
  async function exitCheck(base, { expectEmptyTrash = false } = {}) {
  	const problems = []
  	const rootList = await list(base, files(''))
  	if (JSON.stringify(rootList.items) !== JSON.stringify(expectedRoot)) problems.push(`root listing ${JSON.stringify(rootList.items)} != ${JSON.stringify(expectedRoot)}`)
  	const destructive = {}
  	for (const d of destructiveDirs) {
  		const l = await list(base, files(d))
  		destructive[d] = l.items
  		if (JSON.stringify(l.items) !== JSON.stringify(childrenOf(d))) problems.push(`${d} listing ${JSON.stringify(l.items)} != ${JSON.stringify(childrenOf(d))}`)
  	}
  	const changed = []
  	for (const e of entries.filter(e => !e.dir)) {
  		const r = await req(base, 'GET', files(e.rel))
  		if (r.status !== 200) { changed.push(`${e.rel} (GET ${r.status})`); continue }
  		if (sha256(Buffer.from(await r.arrayBuffer())) !== sha256(readFileSync(e.path))) changed.push(`${e.rel} (content)`)
  		const mtime = Date.parse(r.headers.get('last-modified') ?? '') / 1000
  		if (mtime !== MTIME) changed.push(`${e.rel} (mtime ${mtime})`)
  	}
  	if (changed.length) problems.push(`fixture files changed: ${changed.join(', ')}`)
  	const trash = await list(base, TRASH)
  	if (expectEmptyTrash && trash.items?.length) problems.push(`trash not empty: ${trash.items.length} items`)
  	return { ok: problems.length === 0, root: rootList.items, destructive, filesChecked: entries.filter(e => !e.dir).length, changed, trashItems: trash.items?.length ?? null, problems }
  }
  
  async function resetDestructive(base) {
  	const log = []
  	const del = await req(base, 'DELETE', files(DESTRUCTIVE_DIR))
  	if (![204, 404].includes(del.status)) throw new Error(`DELETE ${DESTRUCTIVE_DIR}: ${del.status}`)
  	log.push(`DELETE ${DESTRUCTIVE_DIR} ${del.status}`)
  	const empty = await req(base, 'DELETE', TRASH)
  	if (![204, 404].includes(empty.status)) throw new Error(`DELETE trash: ${empty.status}`)
  	log.push(`DELETE trash ${empty.status}`)
  	await upload(base, entries.filter(e => e.rel === DESTRUCTIVE_DIR || e.rel.startsWith(`${DESTRUCTIVE_DIR}/`)), log)
  	await fixFolderMtimes(base, ['Projects', ...destructiveDirs], log)
  	const check = await exitCheck(base, { expectEmptyTrash: true })
  	if (!check.ok) throw new Error(`reset exit check failed: ${check.problems.join('; ')}`)
  	return { log, check }
  }
  
  async function seed(base) {
  	const log = []
  	await upload(base, entries, log)
  	await fixFolderMtimes(base, entries.filter(e => e.dir).map(e => e.rel), log)
  	return { log, check: await exitCheck(base) }
  }
  
  return { seed, resetDestructive, exitCheck };
}

export const journeyMeshPlugin = defineEnvironmentPlugin({
  kind: 'environment',
  parse(options) {
    knownOptions(options, ['baseURL', 'username', 'password']);
    const baseURL = new URL(requiredString(options.baseURL, 'baseURL'));
    if (baseURL.protocol !== 'http:' || baseURL.hostname !== '127.0.0.1' || baseURL.username || baseURL.password || baseURL.pathname !== '/' || baseURL.search || baseURL.hash) {
      throw new Error('Focus fixtures require a disposable loopback HTTP installation');
    }
    const username = requiredString(options.username, 'username');
    if (username !== 'focus') throw new Error('Focus fixtures require the dedicated focus account');
    return { baseURL: baseURL.origin, username, password: requiredString(options.password, 'password') };
  },
  structureInputs() {
    return { fixtureRevision: '3810422fc7abac96aa34a1c24e83bc4c9713d497' };
  },
  create({ baseURL, username, password }) {
    const fixtures = fixtureSession(username, password);
    return {
      async setup() {
        await fixtures.seed(baseURL);
        await fixtures.resetDestructive(baseURL);
      },
      async teardown() {
        const check = await fixtures.exitCheck(baseURL);
        if (!check.ok) throw new Error('Focus fixtures changed: ' + check.problems.join('; '));
      }
    };
  }
});
