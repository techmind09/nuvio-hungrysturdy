const { manifest } = require('../manifest.js');
const { getCatalog, getMeta, getStreams } = require('../provider/vegamovies');

function sendJson(res, status, data, cacheSeconds = 300) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (cacheSeconds > 0) {
    res.setHeader(
      'Cache-Control',
      `public, max-age=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 2}`
    );
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.end(JSON.stringify(data));
}

function parseExtra(extraStr) {
  const out = Object.create(null);
  if (!extraStr) return out;
  for (const part of extraStr.split('&')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = decodeURIComponent(part.slice(0, idx));
    const v = decodeURIComponent(part.slice(idx + 1));
    out[k] = v;
  }
  return out;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    return res.end();
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(res, 405, { error: 'Method Not Allowed' }, 0);
  }

  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    // Health check / Root
    if (pathname === '/' || pathname === '') {
      const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:7000';
      const proto = req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http');
      return sendJson(
        res,
        200,
        {
          status: 'ok',
          addon: manifest.name,
          version: manifest.version,
          catalogs: manifest.catalogs.length,
          manifestUrl: `${proto}://${host}/manifest.json`,
        },
        60
      );
    }

    // 1. Manifest
    if (pathname === '/manifest.json') {
      return sendJson(res, 200, manifest, 3600);
    }

    // 2. Catalog: /catalog/:type/:id.json  OR  /catalog/:type/:id/:extra.json
    const catalogMatch = /^\/catalog\/([^/]+)\/([^/]+?)(?:\/([^/]+))?\.json$/.exec(pathname);
    if (catalogMatch) {
      const type = decodeURIComponent(catalogMatch[1]);
      const id = decodeURIComponent(catalogMatch[2]);
      const extra = parseExtra(catalogMatch[3] || '');
      for (const key of ['search', 'skip']) {
        if (!(key in extra) && urlObj.searchParams.has(key)) extra[key] = urlObj.searchParams.get(key);
      }
      if (extra.skip !== undefined && (!/^\d+$/.test(extra.skip) || !Number.isSafeInteger(Number(extra.skip)) || Number(extra.skip) > 10000)) {
        return sendJson(res, 400, { error: 'skip must be an integer between 0 and 10000' }, 0);
      }
      const result = await getCatalog(type, id, extra);
      return sendJson(res, 200, result, extra.search ? 120 : 600);
    }

    // 3. Meta: /meta/:type/:id.json
    const metaMatch = /^\/meta\/([^/]+)\/(.+)\.json$/.exec(pathname);
    if (metaMatch) {
      const type = decodeURIComponent(metaMatch[1]);
      const id = decodeURIComponent(metaMatch[2]);
      const result = await getMeta(type, id);
      return sendJson(res, 200, result, 600);
    }

    // 4. Stream: /stream/:type/:id.json
    const streamMatch = /^\/stream\/([^/]+)\/(.+)\.json$/.exec(pathname);
    if (streamMatch) {
      const type = decodeURIComponent(streamMatch[1]);
      const id = decodeURIComponent(streamMatch[2]);
      const result = await getStreams(type, id);
      return sendJson(res, 200, result, 180);
    }

    return sendJson(res, 404, { error: 'Not Found', path: pathname }, 0);
  } catch (err) {
    if (err instanceof URIError) return sendJson(res, 400, { error: 'Invalid URL encoding' }, 0);
    console.error('[VegaMovies Addon Error]', err);
    return sendJson(res, 500, { error: 'Internal Server Error', message: err.message }, 0);
  }
};

