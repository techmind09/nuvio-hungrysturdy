const FIREBASE_URL = 'https://cloudstreampluginhelper-default-rtdb.firebaseio.com/.json';
const SEAL_PREFIX = 'pa!~';
const DEFAULT_SEAL_KEY = 'pa4u-stream-seal-v1';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

let mainUrl = 'https://play4u.org';
let domainCheckedAt = 0;

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function browserHeaders() {
  return {
    'User-Agent': UA,
    Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: `${mainUrl}/`,
  };
}

async function refreshDomain() {
  if (Date.now() - domainCheckedAt < 5 * 60 * 1000) return;
  domainCheckedAt = Date.now();
  try {
    const res = await fetchWithTimeout(FIREBASE_URL, {}, 5000);
    if (!res.ok) return;
    const data = await res.json();
    const raw = data && (data.play4u || data.play4u_url || data.play4u_domain);
    if (typeof raw === 'string' && raw.includes('play4u')) {
      mainUrl = raw.trim().replace(/^['"]|['"]$/g, '').replace(/\/+$/, '');
    }
  } catch {
    // keep fallback
  }
}

function unseal(value, key = DEFAULT_SEAL_KEY) {
  if (!value || typeof value !== 'string') return '';
  if (!value.startsWith(SEAL_PREFIX)) return value;
  let b64 = value.slice(SEAL_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  const rem = b64.length % 4;
  if (rem === 1) return '';
  if (rem === 2) b64 += '==';
  if (rem === 3) b64 += '=';
  try {
    const raw = Buffer.from(b64, 'base64');
    const kb = Buffer.from(key, 'utf8');
    let out = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i] ^ kb[i % kb.length];
      if (ch < 32 || ch > 126) return '';
      out += String.fromCharCode(ch);
    }
    return out;
  } catch {
    return '';
  }
}

function sealKeyOf(html) {
  const m = /window\.__PA_SEAL_KEY__\s*=\s*"([^"]*)"/.exec(html);
  return m && m[1] ? m[1] : DEFAULT_SEAL_KEY;
}

function extractVar(html, name) {
  const marker = `window.${name} = `;
  const at = html.indexOf(marker);
  if (at < 0) return null;
  let start = html.indexOf('=', at) + 1;
  while (start < html.length && /\s/.test(html[start])) start++;
  if (html[start] !== '{') return null;

  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === '\\') escaped = true;
    else if (c === '"') inStr = !inStr;
    else if (!inStr && (c === '{' || c === '[')) depth++;
    else if (!inStr && (c === '}' || c === ']')) {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  return null;
}

function usableLink(raw) {
  if (!raw) return null;
  if (raw.startsWith('https://') || raw.startsWith('http://')) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('/')) return `${mainUrl}${raw}`;
  return null;
}

function maxHeight(list) {
  if (!Array.isArray(list)) return 0;
  let best = 0;
  for (const q of list) {
    const h =
      (q && Number(q.height)) ||
      (q && typeof q.slug === 'string' && parseInt(q.slug.replace(/p$/i, ''), 10)) ||
      0;
    if (h > best) best = h;
  }
  return best;
}

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function searchPlay4u(query, type) {
  const url = `${mainUrl}/api/search.php?q=${encodeURIComponent(query)}&page=1&per_page=20${
    type ? `&type=${encodeURIComponent(type)}` : ''
  }`;
  try {
    const res = await fetchWithTimeout(url, { headers: browserHeaders() }, 10000);
    if (!res.ok) return [];
    const data = await res.json();
    return (data && Array.isArray(data.items) && data.items) || [];
  } catch {
    return [];
  }
}

async function getStreamsForTitle({ type, title, year, imdbId, season = null, episode = null }) {
  if (!title) return [];
  await refreshDomain();

  const targetType = type === 'series' ? 'series' : 'movie';
  let items = await searchPlay4u(title, targetType);
  if (!items.length) items = await searchPlay4u(title, null);
  if (!items.length) return [];

  const normTarget = normalize(title);
  const scored = items
    .filter((it) => it && typeof it.watch === 'string' && it.watch.startsWith('/'))
    .map((it) => {
      let score = 0;
      if (imdbId && it.imdb_id && it.imdb_id.toLowerCase() === imdbId.toLowerCase()) score += 150;
      const normCand = normalize(it.title);
      if (normCand === normTarget) score += 100;
      else if (normCand.includes(normTarget) || normTarget.includes(normCand)) score += 60;
      if (year && it.year && String(it.year).startsWith(String(year))) score += 30;
      if (it.media_type === targetType) score += 20;
      return { it, score };
    })
    .sort((a, b) => b.score - a.score);

  const match = scored[0] && scored[0].score >= 55 ? scored[0].it : null;
  if (!match) return [];

  const pageUrl = `${mainUrl}${match.watch}`;
  let html = '';
  try {
    const res = await fetchWithTimeout(pageUrl, { headers: browserHeaders() }, 12000);
    if (!res.ok) return [];
    html = await res.text();
  } catch {
    return [];
  }

  const sealKey = sealKeyOf(html);
  const streamHeaders = {
    Referer: `${mainUrl}/`,
    Origin: mainUrl,
    'User-Agent': UA,
  };
  const streams = [];

  if (match.watch.includes('/watch/')) {
    const rawVar = extractVar(html, '__PA_PLAY__');
    if (!rawVar) return [];
    let play;
    try {
      play = JSON.parse(rawVar);
    } catch {
      return [];
    }
    if (!play || !play.ok || !Array.isArray(play.streams)) return [];

    for (const s of play.streams) {
      let link = usableLink(unseal(s.m3u8_url, sealKey));
      if (!link && s.domain_name && typeof s.m3u8_path === 'string' && s.m3u8_path.startsWith('/')) {
        link = `https://${s.domain_name}${s.m3u8_path}`;
      }
      if (!link) continue;

      const q = maxHeight(s.qualities) || 1080;
      const qLabel = q > 0 ? `${q}p` : 'HD';
      const audio = Array.isArray(s.languages)
        ? s.languages.map((l) => l && l.name).filter(Boolean).join(' / ')
        : '';
      const label = (s.label || 'Play4u').trim();

      streams.push({
        name: `Play4u\n${qLabel}`,
        title: `${label} ${qLabel}${audio ? ` • ${audio}` : ''}\n${match.title || title}`,
        url: link,
        behaviorHints: {
          notWebReady: true,
          proxyHeaders: { request: streamHeaders },
        },
      });
    }
    return streams;
  }

  // Series handling
  const rawSeries = extractVar(html, '__PA_SERIES__');
  if (!rawSeries) return [];
  let series;
  try {
    series = JSON.parse(rawSeries);
  } catch {
    return [];
  }
  const seasons = (series && series.seasons) || {};
  const targetS = Number(season || 1);
  const targetE = Number(episode || 1);

  let seasonObj = seasons[String(targetS)];
  if (!seasonObj) {
    seasonObj = Object.values(seasons).find((s) => s && Number(s.number) === targetS);
  }
  if (!seasonObj || !seasonObj.episodes) return [];

  let epObj = seasonObj.episodes[String(targetE)];
  if (!epObj) {
    epObj = Object.values(seasonObj.episodes).find((e) => e && Number(e.number) === targetE);
  }
  if (!epObj || !epObj.hls) return [];

  const link = usableLink(unseal(epObj.hls, sealKey));
  if (!link) return [];

  const q = maxHeight(epObj.qualities) || 1080;
  const qLabel = q > 0 ? `${q}p` : 'HD';
  const audio = Array.isArray(epObj.languages)
    ? epObj.languages.map((l) => l && l.name).filter(Boolean).join(' / ')
    : '';

  streams.push({
    name: `Play4u\n${qLabel}`,
    title: `Play4u ${qLabel}${audio ? ` • ${audio}` : ''}\nS${targetS}E${targetE} • ${epObj.title || title}`,
    url: link,
    behaviorHints: {
      notWebReady: true,
      proxyHeaders: { request: streamHeaders },
    },
  });

  return streams;
}

module.exports = {
  name: 'Play4u',
  getStreamsForTitle,
};
