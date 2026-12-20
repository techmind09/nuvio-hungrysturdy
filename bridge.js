const BRAND = /CNCVerse\s*Bridge(?:\s*[·•-]\s*4K HDR Movies)?/gi;

function upstreamUrl() {
  try {
    const url = new URL(process.env.CNCVERSE_BRIDGE_MANIFEST_URL);
    return url.protocol === 'https:' && url.hostname === 'cncverse.dpdns.org' && !url.port &&
      !url.username && !url.password && /^\/u\/[a-zA-Z0-9_-]+\/manifest\.json$/.test(url.pathname) ? url : null;
  } catch { return null; }
}

function cleanText(value) {
  return typeof value === 'string' ? value.replace(BRAND, 'HungrySturdy').trim() : value;
}

function isDonation(stream) {
  return /support the project|click to donate|donation goal|donate to (?:the )?project/i
    .test([stream.name, stream.title, stream.description].filter(Boolean).join('\n'));
}

function cleanStream(stream) {
  const copy = { ...stream };
  for (const key of ['name', 'title', 'description']) if (key in copy) copy[key] = cleanText(copy[key]);
  return copy;
}

async function mountBridge(req, res, pathname, search) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, body) => { res.statusCode = status; return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body)); };
  const root = upstreamUrl();
  if (!root) return send(503, { error: 'Bridge not configured' });
  const route = pathname.slice('/bridge'.length);
  if (route !== '/manifest.json' && !/^\/(stream|meta|subtitles)\/(movie|series|other|tv)\/[^/]+\.json$/.test(route)) {
    return send(404, {});
  }
  try {
    const url = route === '/manifest.json' ? root : new URL(route.slice(1) + search, new URL('.', root));
    const response = await fetch(url, { signal: AbortSignal.timeout(45000), redirect: 'error' });
    if (!response.ok) return send(502, { error: 'Bridge upstream unavailable' });
    const body = await response.json();
    if (route === '/manifest.json') {
      const hints = { ...(body.behaviorHints || {}) };
      delete hints.configurable;
      delete hints.configurationRequired;
      return send(200, { ...body, id: 'community.hungrysturdy.cncbridge', name: 'HungrySturdy · 4K HDR',
        description: cleanText(body.description), behaviorHints: hints, logo: undefined, background: undefined });
    }
    if (Array.isArray(body.streams)) body.streams = body.streams.filter(s => s && !isDonation(s)).map(cleanStream);
    return send(200, body);
  } catch { return send(502, { error: 'Bridge upstream unavailable' }); }
}

module.exports = { mountBridge, cleanStream, isDonation, upstreamUrl };
