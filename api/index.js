const { manifest } = require('../manifest.js');
const { combinedManifest, externalCatalog, externalMeta, catalogStatus } = require('../external-catalog');

let provider;
try {
  provider = require('../providers/index.js');
} catch {
  provider = require('../provider/index.js');
}

const { getCatalog, getMeta, getStreams, debugStreams, getStatus } = provider;

function sendJson(res, status, data, cacheSeconds = 300, isHead = false) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  if (cacheSeconds > 0) {
    res.setHeader(
      'Cache-Control',
      `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds * 6}, stale-while-revalidate=${cacheSeconds * 12}`
    );
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  if (isHead) return res.end();
  res.end(JSON.stringify(data));
}

function safeDecode(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function parseExtra(extraStr) {
  const out = Object.create(null);
  if (!extraStr) return out;
  for (const part of extraStr.split('&')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = safeDecode(part.slice(0, idx));
    const v = safeDecode(part.slice(idx + 1));
    out[k] = v;
  }
  return out;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    return res.end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, OPTIONS');
    return sendJson(res, 405, { error: 'Method Not Allowed' }, 0);
  }

  const isHead = req.method === 'HEAD';

  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const rawPath = urlObj.searchParams.get('__path') || urlObj.pathname || '/';

    let pathname = rawPath.replace(/\/+/g, '/');
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }

    if (pathname === '/hungrysturdy' || pathname.startsWith('/hungrysturdy/')) {
      return require('./hungry').mount(req, res, pathname, urlObj.searchParams);
    }
    if (pathname.startsWith('/bridge/')) {
      const query = new URLSearchParams(urlObj.searchParams);
      query.delete('__path');
      return require('../bridge').mountBridge(req, res, pathname, query.size ? '?' + query.toString() : '');
    }
    if (pathname.startsWith('/manifest.json/')) {
      pathname = pathname.slice('/manifest.json'.length);
    }

    // Health check (/health)
    if (pathname === '/health') {
      const liveManifest = await combinedManifest(manifest);
      const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:7000';
      const proto = req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http');
      return sendJson(
        res,
        200,
        {
          status: 'ok',
          addon: manifest.name,
          version: manifest.version,
          catalogs: liveManifest.catalogs.length,
          catalogIntegration: catalogStatus(),
          manifestUrl: `${proto}://${host}/manifest.json`,
          modules: typeof getStatus === 'function' ? getStatus() : null,
        },
        0,
        isHead
      );
    }

    // 1. Manifest
    if (
      pathname === '/' ||
      pathname === '' ||
      pathname === '/manifest' ||
      pathname === '/manifest.json' ||
      pathname === '/api/index' ||
      pathname === '/api/index.js' ||
      pathname.endsWith('/manifest.json')
    ) {
      return sendJson(res, 200, await combinedManifest(manifest), 300, isHead);
    }

    // 2. Catalog
    const catalogMatch = /^\/catalog\/([^/]+)\/([^/]+?)(?:\/([^/]+))?\.json$/.exec(pathname);
    if (catalogMatch) {
      const type = safeDecode(catalogMatch[1]);
      const id = safeDecode(catalogMatch[2]);
      const extra = parseExtra(catalogMatch[3] || '');
      for (const key of ['search', 'skip', 'genre']) {
        if (!(key in extra) && urlObj.searchParams.has(key)) {
          extra[key] = urlObj.searchParams.get(key);
        }
      }
      if (
        extra.skip !== undefined &&
        (!/^\d+$/.test(extra.skip) ||
          !Number.isSafeInteger(Number(extra.skip)) ||
          Number(extra.skip) > 10000)
      ) {
        return sendJson(res, 400, { error: 'skip must be an integer between 0 and 10000' }, 0, isHead);
      }
      let result = id.startsWith('scp_')
        ? await externalCatalog(type, id, extra)
        : await getCatalog(type, id, extra);
      if (id.startsWith('scp_') && !result?.metas?.length && !extra.genre && !extra.search) {
        const fallback = {
          'movie:scp_global_movie_popular_global_cv24': 'hs_popular',
          'movie:scp_global_movie_top_global_cv24': 'hs_top_rated',
          'series:scp_global_series_popular_global_cv24': 'hs_series_popular',
          'series:scp_global_series_top_global_cv24': 'hs_series_top_rated',
        }[type + ':' + id.replace(/_[a-f0-9]{10}$/, '')];
        if (fallback) result = await getCatalog(type, fallback, extra);
      }
      return sendJson(res, 200, result, result?.metas?.length ? (extra.search ? 120 : 300) : 0, isHead);
    }

    // 3. Meta
    const metaMatch = /^\/meta\/([^/]+)\/(.+)\.json$/.exec(pathname);
    if (metaMatch) {
      const type = safeDecode(metaMatch[1]);
      const id = safeDecode(metaMatch[2]);
      const result = (id.startsWith('tt') ? await externalMeta(type, id) : null) || await getMeta(type, id);
      return sendJson(res, 200, result, 600, isHead);
    }

    // 4. Stream
    const streamMatch = /^\/stream\/([^/]+)\/(.+)\.json$/.exec(pathname);
    if (streamMatch) {
      const type = safeDecode(streamMatch[1]);
      const id = safeDecode(streamMatch[2]);
      const result = await getStreams(type, id);
      return sendJson(res, 200, result, 180, isHead);
    }

    // 5. Debug (/debug/movie/tt0816692.json OR /debug/movie/title:Jailer%202|2026.json)
    const debugMatch = /^\/debug\/([^/]+)\/(.+)\.json$/.exec(pathname);
    if (debugMatch) {
      if (typeof debugStreams !== 'function') {
        return sendJson(
          res,
          500,
          {
            error: 'debugStreams is not exported from providers/index.js',
            exportsFound: Object.keys(provider || {}),
          },
          0,
          isHead
        );
      }
      const type = safeDecode(debugMatch[1]);
      const id = safeDecode(debugMatch[2]);
      const result = await debugStreams(type, id);
      return sendJson(res, 200, result, 0, isHead);
    }

    return sendJson(res, 404, { error: 'Not Found', path: pathname, rawUrl: req.url }, 0, isHead);
  } catch (err) {
    if (err instanceof URIError) {
      return sendJson(res, 400, { error: 'Invalid URL encoding' }, 0, isHead);
    }
    console.error('[HungrySturdy Addon Error]', err);
    return sendJson(res, 500, { error: 'Internal Server Error', message: err.message }, 0, isHead);
  }
};
