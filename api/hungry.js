// Mount the HungrySturdy resolver alongside the existing catalog service.
const buckets = new Map();
let active = 0;
function allowed(req) {
  const now = Date.now();
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  const key = forwarded.at(-1) || req.socket?.remoteAddress || 'unknown';
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.start >= 60000) {
    bucket = { start: now, count: 0 };
    if (buckets.size >= 5000) buckets.delete(buckets.keys().next().value);
    buckets.set(key, bucket);
  }
  return ++bucket.count <= 200;
}
function mount(req, res, pathname, searchParams) {
  const path = pathname.slice('/hungrysturdy'.length) || '/';
  if (!/^\/(?:health$|resolve\/|aggregate\/|stremio\/)/.test(path)) {
    res.statusCode = 404; return res.end();
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
    res.statusCode = 204; return res.end();
  }
  if (!allowed(req) || active >= 90) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Retry-After', '60');
    res.statusCode = 429; return res.end('{"streams":[]}');
  }
  const query = new URLSearchParams(searchParams);
  query.delete('__path');
  req.url = path + (query.size ? '?' + query.toString() : '');
  const tmdb = require('../providers/tmdbCatalog');
  require('../nuvio-providers/metadata').setContextResolvers(tmdb.getStreamContext, tmdb.getContextForImdb);
  const { server } = require('../nuvio-providers/server');
  active++;
  const release = () => { active--; res.removeListener('close', release); res.removeListener('finish', release); };
  res.once('close', release);
  res.once('finish', release);
  server.emit('request', req, res);
}
module.exports = { mount };
