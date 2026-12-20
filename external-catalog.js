const PREFIX = 'scp_';
let cached, pending, retryAfter = 0, lastError = null;
const pages = new Map();
const pageRequests = new Map();

function configuredManifest() {
  try {
    const url = new URL(process.env.STREMIO_CATALOG_MANIFEST_URL);
    if (url.protocol !== 'https:' || url.hostname !== 'apps.soluserv.es' || url.username || url.password ||
      !/^\/stremio_catalog_plus\/[a-zA-Z0-9._-]+\/manifest\.json$/.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}

async function fetchJson(url) {
  const signal = AbortSignal.timeout(18000);
  let response;
  for (let hop = 0; hop <= 3; hop++) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password || target.port ||
        !['apps.soluserv.es', 'scplus.duckdns.org'].includes(target.hostname)) throw Error('Invalid catalog redirect');
    response = await fetch(target, { signal, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    if (!location || hop === 3) throw Error('Invalid catalog redirect');
    url = new URL(location, target);
  }
  if (!response.ok) throw Error('HTTP_' + response.status);
  return response.json();
}

async function catalogManifest() {
  const url = configuredManifest();
  if (!url) return null;
  if (cached && cached.until > Date.now()) return cached.value;
  if (retryAfter > Date.now()) return cached?.value || null;
  if (!pending) pending = fetchJson(url).then(value => {
    if (!Array.isArray(value.catalogs)) throw Error('Invalid catalog manifest');
    lastError = null;
    cached = { value, until: Date.now() + 600000 };
    return value;
  }).catch(error => {
    const code = error.cause?.code || error.code || error.message;
    lastError = /^[A-Z0-9_]{1,60}$/.test(code || '') ? code : 'UPSTREAM_ERROR';
    retryAfter = Date.now() + 30000;
    return cached?.value || null;
  }).finally(() => { pending = null; });
  return pending;
}

async function combinedManifest(base) {
  const upstream = await catalogManifest();
  if (!upstream) return base;
  const catalogs = upstream.catalogs.filter(c => ['movie', 'series'].includes(c.type) && typeof c.id === 'string')
    .map(c => ({ ...c, id: PREFIX + c.id, name: c.name + ' · Streaming Catalogs Plus' }));
  const resources = base.resources.map(r => r && typeof r === 'object' && r.name === 'meta'
    ? { ...r, idPrefixes: [...new Set([...(r.idPrefixes || []), 'tt'])] } : r);
  return { ...base, catalogs: [...base.catalogs, ...catalogs], resources };
}

async function externalCatalog(type, id, extra = {}) {
  if (!id.startsWith(PREFIX)) return null;
  const manifest = await catalogManifest(), root = configuredManifest();
  const row = manifest?.catalogs.find(c => c.type === type && c.id === id.slice(PREFIX.length));
  if (!row || !root) return { metas: [] };
  const allowed = new Set((row.extra || []).map(e => e.name));
  const params = Object.entries(extra).filter(([k, v]) => allowed.has(k) && typeof v === 'string' && v.length <= 300)
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const route = `catalog/${encodeURIComponent(type)}/${encodeURIComponent(row.id)}${params ? '/' + params : ''}.json`;
  const key = route;
  const previous = pages.get(key);
  if (previous && Date.now() - previous.time < 300000) return previous.data;
  if (!pageRequests.has(key)) {
    const request = fetchJson(new URL(route, new URL('.', root))).then(data => {
      if (!Array.isArray(data.metas) || !data.metas.length) return previous?.data || { metas: [] };
      if (pages.size >= 500) pages.delete(pages.keys().next().value);
      pages.set(key, { time: Date.now(), data });
      return data;
    }).catch(() => previous?.data || { metas: [] }).finally(() => pageRequests.delete(key));
    pageRequests.set(key, request);
  }
  return pageRequests.get(key);
}

async function externalMeta(type, id) {
  const root = configuredManifest();
  if (!root || !['movie', 'series'].includes(type) || !/^(tt\d+|tmdb:(movie|series):\d+)$/.test(id)) return null;
  try { return await fetchJson(new URL(`meta/${type}/${encodeURIComponent(id)}.json`, new URL('.', root))); }
  catch { return null; }
}

function catalogStatus() {
  return { configured: !!configuredManifest(), catalogs: cached?.value.catalogs.length || 0, error: lastError };
}

module.exports = { combinedManifest, externalCatalog, externalMeta, configuredManifest, catalogStatus };
