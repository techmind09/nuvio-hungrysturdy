const cheerio = require('cheerio');
const { CATALOG_ROWS } = require('../manifest.js');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ============================================================================
// 1. FirebaseDomainHelper
// ============================================================================
const FIREBASE_URL = 'https://cloudstreampluginhelper-default-rtdb.firebaseio.com/.json';
const CACHE_TTL_MS = 5 * 60 * 1000;

const firebaseCache = {
  domains: {},
  lastLoadTime: 0,
  everLoaded: false,
  inFlight: null,
};

async function loadFirebaseDomains(force = false) {
  const now = Date.now();
  if (!force && firebaseCache.everLoaded && now - firebaseCache.lastLoadTime < CACHE_TTL_MS) {
    return;
  }
  if (firebaseCache.inFlight) return firebaseCache.inFlight;

  firebaseCache.inFlight = (async () => {
    try {
      const res = await fetchWithTimeout(FIREBASE_URL, { headers: browserHeaders() }, 5000);
      if (res && res.ok) {
        const parsed = await res.json();
        const cleaned = {};
        for (const [k, v] of Object.entries(parsed || {})) {
          if (typeof v === 'string' && v.trim()) {
            cleaned[k] = v.trim().replace(/^['"]|['"]$/g, '').trim().replace(/\/+$/, '');
          }
        }
        firebaseCache.domains = cleaned;
        firebaseCache.everLoaded = true;
      }
    } catch {
      // keep fallback domains
    } finally {
      firebaseCache.lastLoadTime = Date.now();
      firebaseCache.inFlight = null;
    }
  })();

  return firebaseCache.inFlight;
}

async function getFirebaseDomain(key) {
  await loadFirebaseDomains();
  const d = firebaseCache.domains;
  return d[key] || d[`${key}_url`] || d[`${key}_domain`] || null;
}

// ============================================================================
// 2. VegaNet Helpers
// ============================================================================
function browserHeaders(referer = null, extra = {}) {
  const h = {
    'User-Agent': UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    ...extra,
  };
  if (referer) h.Referer = referer;
  return h;
}

function originOf(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return url;
  }
}

function hostOf(url) {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function retry(fn, attempts = 3, gapMs = 700) {
  for (let i = 0; i < attempts; i++) {
    try {
      const out = await fn();
      if (out !== null && out !== undefined) return out;
    } catch {
      // retry
    }
    if (i < attempts - 1) await sleep(gapMs);
  }
  return null;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isCfChallenge(status, headers, body) {
  if (headers && headers.get('cf-mitigated') === 'challenge') return true;
  const low = (body || '').toLowerCase();
  return (
    (low.includes('just a moment') && low.includes('challenge-platform')) ||
    low.includes('checking your browser') ||
    status === 403 ||
    status === 503
  );
}

// Optional CF proxy support via env var CF_PROXY_URL (e.g. https://your-worker/?url=)
async function fetchPage(url, { referer = null, headers = null, timeoutMs = 18000 } = {}) {
  const reqHeaders = headers || browserHeaders(referer);
  try {
    const res = await fetchWithTimeout(url, { headers: reqHeaders, redirect: 'follow' }, timeoutMs);
    const text = await res.text();
    if (res.ok && !isCfChallenge(res.status, res.headers, text)) {
      return { ok: true, status: res.status, url: res.url || url, text, headers: res.headers };
    }
  } catch {
    // fall through to optional proxy
  }

  const cfProxy = process.env.CF_PROXY_URL;
  if (cfProxy) {
    try {
      const proxied = `${cfProxy}${encodeURIComponent(url)}`;
      const res = await fetchWithTimeout(proxied, { headers: reqHeaders, redirect: 'follow' }, 25000);
      const text = await res.text();
      if (res.ok) {
        return { ok: true, status: res.status, url, text, headers: res.headers };
      }
    } catch {
      // ignore
    }
  }

  return null;
}

function qualityOf(label) {
  if (!label) return 0;
  const m = /(\d{3,4})[pP]/.exec(label);
  if (m) return parseInt(m[1], 10);
  const low = label.toLowerCase();
  if (low.includes('8k')) return 4320;
  if (low.includes('4k') || low.includes('uhd')) return 2160;
  if (low.includes('2k')) return 1440;
  return 0;
}

function base64Decode(str) {
  const cleaned = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = cleaned.length % 4 ? cleaned + '='.repeat(4 - (cleaned.length % 4)) : cleaned;
  return Buffer.from(padded, 'base64').toString('utf8');
}

function decodeDoubleBase64(encoded) {
  try {
    return base64Decode(base64Decode(encoded));
  } catch {
    return null;
  }
}

function decodeParam(encoded) {
  try {
    const once = base64Decode(encoded);
    if (once.startsWith('http')) return once;
    const twice = base64Decode(once);
    return twice.startsWith('http') ? twice : null;
  } catch {
    return null;
  }
}

async function runPool(items, limit, worker) {
  const results = [];
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const cur = idx++;
      try {
        results[cur] = await worker(items[cur], cur);
      } catch {
        results[cur] = null;
      }
    }
  });
  await Promise.all(workers);
  return results;
}

// ============================================================================
// 3. ID Encoding Helpers (vega:<base64url>[:season:episode])
// ============================================================================
function encodeVegaId(url) {
  return `vega:${Buffer.from(url, 'utf8').toString('base64url')}`;
}

function decodeVegaId(rawId) {
  const parts = String(rawId || '').split(':');
  if (parts[0] !== 'vega' || !parts[1]) return null;
  try {
    const url = Buffer.from(parts[1], 'base64url').toString('utf8');
    if (!url.startsWith('http')) return null;
    const season = parts[2] !== undefined ? parseInt(parts[2], 10) : null;
    const episode = parts[3] !== undefined ? parseInt(parts[3], 10) : null;
    return {
      url,
      season: Number.isFinite(season) ? season : null,
      episode: Number.isFinite(episode) ? episode : null,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// 4. VegaSites (VegaMovies + RogMovies)
// ============================================================================
class Site {
  constructor(id, label, base, aliases = []) {
    this.id = id;
    this.label = label;
    this.base = base;
    this.aliases = aliases;
  }
  get host() {
    return this.base.replace(/^https?:\/\//i, '');
  }
  get knownHosts() {
    return [this.host, ...this.aliases];
  }
  rebase(newBase) {
    const clean = String(newBase || '').trim().replace(/^['"]|['"]$/g, '').trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(clean);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port) return;
      if (!this.aliases.includes(this.host)) this.aliases.push(this.host);
      this.base = parsed.origin;
    } catch {
      // Retain the last working domain when the domain feed is malformed.
    }
  }
}

const VEGA = new Site('v', 'Vegamovies', 'https://vegamovies.lease', [
  'vegamovies.lease',
  'new1.vegamovies.lease',
]);
const ROG = new Site('r', 'Rogmovies', 'https://rogmovies.autos', [
  'rogmovies.autos',
  'rogmovies.im',
  'rogmovies.one',
  'rogmovies.asia',
]);
const ALL_SITES = [VEGA, ROG];

let domainsCheckedAt = 0;
let domainsInFlight = null;

async function refreshDomains() {
  if (domainsInFlight) return domainsInFlight;
  if (Date.now() - domainsCheckedAt < CACHE_TTL_MS) return;
  domainsInFlight = (async () => {
    const [vDom, rDom] = await Promise.all([
      getFirebaseDomain('vegamovies'),
      getFirebaseDomain('rogmovies'),
    ]);
    if (vDom) VEGA.rebase(vDom);
    if (rDom) ROG.rebase(rDom);
    domainsCheckedAt = Date.now();
  })();
  try {
    await domainsInFlight;
  } finally {
    domainsInFlight = null;
  }
}

function siteOf(url) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port) return null;
    return ALL_SITES.find((s) => s.knownHosts.some((h) => parsed.hostname.toLowerCase() === h.toLowerCase())) || null;
  } catch {
    return null;
  }
}

function htmlUnescape(s) {
  return String(s || '')
    .replace(/&#038;|&amp;/g, '&')
    .replace(/&#8211;/g, '-')
    .replace(/&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function cleanTitle(raw) {
  let t = htmlUnescape(raw)
    .split(' ~ ')[0]
    .split('~ VeGaMovies')[0]
    .split('~ RogMovies')[0]
    .replace(/^\s*download\s+/i, '')
    .replace(/\s+all episodes.*$/i, '')
    .replace(/\s*\|\s*(480p|720p|1080p|2160p|4K).*$/i, '')
    .replace(/\s*[-–]\s*(480p|720p|1080p|2160p|4K).*$/i, '')
    .trim();

  const m = /^(.*?)\s*\((\d{4})\)\s*(.*)$/.exec(t);
  if (m) {
    t = !m[3].trim() ? m[1] : `${m[1]} (${m[2]})`;
  }
  return t.replace(/\s+/g, ' ').trim();
}

function looksLikeSeries(raw) {
  const s = String(raw || '');
  return (
    /\bseason\s*\d|\bS\d{1,2}\s*[-+Ee]|\bS\d{1,2}\b.*\bS\d{1,2}\b|complete series|\(S\d/i.test(s) ||
    (/series/i.test(s) && !/web series/i.test(s)) ||
    /tv show/i.test(s)
  );
}

function posterFromUrl(raw) {
  const unescaped = htmlUnescape(raw);
  if (!unescaped.startsWith('http')) return null;
  const m = /[?&]u=([A-Za-z0-9+/=_-]+)/.exec(unescaped);
  if (m) {
    const decoded = decodeParam(m[1]);
    if (decoded) return decoded;
  }
  if (/^https?:\/\/img\./i.test(unescaped)) return null;
  return unescaped;
}

function toMetaPreview(site, title, url, poster, qualityText) {
  if (!title || !url) return null;
  const abs = url.startsWith('http')
    ? url
    : `${site.base}${url.startsWith('/') ? '' : '/'}${url}`;
  const name = cleanTitle(title);
  if (!name) return null;

  const isSeries = looksLikeSeries(title);
  const yearMatch = /\((19\d{2}|20\d{2})\)/.exec(title);

  return {
    id: encodeVegaId(abs),
    type: isSeries ? 'series' : 'movie',
    name,
    poster: poster ? posterFromUrl(poster) : undefined,
    posterShape: 'poster',
    releaseInfo: yearMatch ? yearMatch[1] : undefined,
    description: qualityText ? `${qualityText} • ${site.label}` : site.label,
    _url: abs,
    _rawTitle: title,
  };
}

function parseCards(site, html) {
  const $ = cheerio.load(html);
  const out = [];
  const seen = new Set();

  $('a[itemprop="itemListElement"]').each((_, el) => {
    const a = $(el);
    const href = (a.attr('href') || '').trim();
    const img = a.find('img').first();
    const title =
      a.find('.poster-title').first().text().trim() ||
      (img.attr('alt') || '').trim();
    const src = img.attr('src') || '';
    const dataSrc = img.attr('data-src') || '';
    const poster = src.startsWith('http') ? src : dataSrc.startsWith('http') ? dataSrc : null;
    const qualityText = a.find('.poster-quality').first().text().trim() || null;

    const item = toMetaPreview(site, title, href, poster, qualityText);
    if (item && !seen.has(item._url)) {
      seen.add(item._url);
      out.push(item);
    }
  });

  return out;
}

async function catalogPage(site, path, page = 1) {
  const url = !path
    ? page > 1
      ? `${site.base}/page/${page}/`
      : `${site.base}/`
    : page > 1
      ? `${site.base}/${path}/page/${page}/`
      : `${site.base}/${path}/`;

  const res = await retry(
    () => fetchPage(url, { referer: `${site.base}/`, timeoutMs: 15000 }),
    2,
    600
  );
  if (!res) return [];
  return parseCards(site, res.text);
}

async function tsSearch(site, query, page = 1) {
  const url = `${site.base}/ts-search.php?q=${encodeURIComponent(query)}&page=${page}`;
  const text = await retry(
    async () => {
      const r = await fetchWithTimeout(
        url,
        { headers: browserHeaders(`${site.base}/search.html?q=${encodeURIComponent(query)}`) },
        12000
      );
      return r && r.ok ? await r.text() : null;
    },
    3,
    600
  );

  if (!text) return [];
  let hits = [];
  try {
    hits = JSON.parse(text).hits || [];
  } catch {
    return [];
  }

  const out = [];
  for (const h of hits) {
    const d = h && h.document;
    if (!d) continue;
    const poster =
      typeof d.post_thumbnail === 'string' && d.post_thumbnail.startsWith('http')
        ? d.post_thumbnail
        : null;
    const qualityText = Array.isArray(d.category)
      ? d.category.find((c) => /2160p|4k|uhd|1080p|720p|480p/i.test(c)) || null
      : null;
    const item = toMetaPreview(site, d.post_title, d.permalink, poster, qualityText);
    if (item) out.push(item);
  }
  return out;
}

// ============================================================================
// 5. VegaSources (Drive Page + All Host Resolvers)
// ============================================================================
const DEAD_HOSTS = /megaup|viking|vik1ng|telegram|t\.me/i;
const BUTTON_JUNK =
  /vglist|t\.me|telegram|imdb\.com|google\.com\/search|whatsapp|share|facebook|twitter|pinterest|report|hubcloud\.(foo|cx)|\/admin|login|signup|\bidm\b|\bida\b|category|\/tag\/|\/author\/|\/page\//i;
const DETAIL_BUTTON_JUNK =
  /vglist|telegram|t\.me|imdb|google\.com\/search|whatsapp|share|facebook|twitter|pinterest|report/i;

function isServerLink(href) {
  if (!href || DEAD_HOSTS.test(href)) return false;
  const h = href.toLowerCase();
  return (
    h.startsWith('http') &&
    (h.includes('nexdrive') ||
      h.includes('vcloud') ||
      h.includes('vegadrive') ||
      h.includes('fastdl') ||
      h.includes('filebee') ||
      h.includes('filepress') ||
      h.includes('fpgo') ||
      h.includes('gofile') ||
      h.includes('hubcloud') ||
      h.includes('pixeldrain') ||
      h.includes('gpdl') ||
      h.includes('.r2.dev') ||
      h.includes('.r2.cloudflarestorage.com') ||
      h.includes('buzzserver') ||
      h.includes('10gbps'))
  );
}

const drivePageCache = new Map();
const verifiedUrls = new Set();

function parseDrivePage(html) {
  const $ = cheerio.load(html);
  const scope = $('.entry, article, .post-inner').first().length
    ? $('.entry, article, .post-inner').first()
    : $.root();

  const servers = [];
  const seenServerUrls = new Set();

  scope.find('a[href]').each((_, el) => {
    const a = $(el);
    const href = (a.attr('href') || '').trim();
    const label =
      a.find('button').first().text().replace(/\s+/g, ' ').trim() ||
      a.text().replace(/\s+/g, ' ').trim();
    if (!label || !isServerLink(href)) return;
    if (BUTTON_JUNK.test(href) || BUTTON_JUNK.test(label)) return;
    if (/batch|zip\b/i.test(label)) return;
    if (!seenServerUrls.has(href)) {
      seenServerUrls.add(href);
      servers.push({ label, href });
    }
  });

  const episodes = new Map();
  scope.find('h3, h4, h5').each((_, headEl) => {
    const text = $(headEl).text();
    const m = /episodes?\s*:?\s*0*(\d{1,3})/i.exec(text);
    if (!m) return;
    const num = parseInt(m[1], 10);
    if (!Number.isFinite(num) || episodes.has(num)) return;

    const links = [];
    let sib = $(headEl).next();
    while (sib.length && !/^h[3-5]$/i.test(sib[0].tagName || '')) {
      const anchors = sib.is('a[href]') ? sib : sib.find('a[href]');
      anchors.each((__, aEl) => {
        const a = $(aEl);
        const href = (a.attr('href') || '').trim();
        const label =
          a.find('button').first().text().replace(/\s+/g, ' ').trim() ||
          a.text().replace(/\s+/g, ' ').trim();
        if (!label || !isServerLink(href)) return;
        if (BUTTON_JUNK.test(href) || BUTTON_JUNK.test(label)) return;
        links.push({ label, href });
      });
      sib = sib.next();
    }
    if (links.length) episodes.set(num, links);
  });

  return { servers, episodes };
}

async function fetchDrivePage(url) {
  const cached = drivePageCache.get(url);
  if (cached && Date.now() - cached.ts < 10 * 60 * 1000) return cached.data;

  const res = await fetchPage(url, { referer: 'https://nexdrive.beer/', timeoutMs: 14000 });
  if (!res) return null;
  if (/file (is )?deleted|not found/i.test(res.text)) return null;

  const page = parseDrivePage(res.text);
  drivePageCache.set(url, { data: page, ts: Date.now() });
  if (drivePageCache.size > 200) drivePageCache.delete(drivePageCache.keys().next().value);
  return page;
}

function pixelApi(href) {
  const id = href.split('?')[0].split('#')[0].split('/').pop();
  return `${originOf(href)}/api/file/${id}`;
}

function directServer(href) {
  const h = href.toLowerCase();
  if (h.includes('.r2.cloudflarestorage.com')) return [{ name: 'FSLv2', url: href, headers: {} }];
  if (h.includes('.r2.dev')) return [{ name: 'FSL', url: href, headers: {} }];
  if (h.includes('pixeldrain')) return [{ name: 'PixelDrain', url: pixelApi(href), headers: {} }];
  return [];
}

function serverNameOf(label, href) {
  const low = (label || '').toLowerCase();
  const h = (href || '').toLowerCase();
  if (low.includes('fslv2') || low.includes('fsl v2') || low.includes('fsl2')) return 'FSLv2';
  if (low.includes('fsl')) return 'FSL';
  if (low.includes('pixelserver') || low.includes('pixel server') || low.includes('pixeldrain'))
    return 'PixelDrain';
  if (low.includes('gofile')) return 'GoFile';
  if (low.includes('10gbps')) return '10Gbps';
  if (low.includes('buzzserver')) return 'BuzzServer';
  if (low.includes('instant download') || low.includes('instant dl')) return 'Instant Download';
  if (low.includes('vegadrive') || low.includes('v-drive') || low.includes('skydrop'))
    return 'V-Drive';
  if (low.includes('vcloud') || low.includes('v-cloud')) return 'V-Cloud';
  if (low.includes('g-direct') || low.includes('gdirect') || low.includes('fastdl'))
    return 'G-Direct';
  if (low.includes('filepress') || low.includes('filebee')) return 'Filepress';
  if (h.includes('.r2.cloudflarestorage.com')) return 'FSLv2';
  if (h.includes('.r2.dev')) return 'FSL';
  if (h.includes('pixeldrain')) return 'PixelDrain';
  if (h.includes('gpdl')) return '10Gbps';
  return null;
}

function vcloudHeaders(referer = null) {
  return browserHeaders(referer, { Cookie: 'xla=s4t' });
}

async function addServer(out, name, href) {
  if (name === '10Gbps') {
    const direct = await gpdlDirect(href);
    if (direct) out.push({ name, url: direct, headers: {} });
  } else if (name === 'GoFile') {
    const direct = await gofileDirect(href);
    if (direct) out.push({ name, url: direct, headers: {} });
  } else if (name === 'PixelDrain') {
    out.push({ name, url: pixelApi(href), headers: {} });
  } else {
    out.push({ name, url: href, headers: {} });
  }
}

async function vcloudTarget(url) {
  const first = await fetchPage(url, { headers: vcloudHeaders(null), timeoutMs: 15000 });
  if (!first) return null;
  const base = originOf(first.url);

  const tokenRe = /var\s+url\s*=\s*atob\s*\(\s*atob\s*\(\s*['"]([^'"]+)['"]/;
  const plainRe = /var\s+url\s*=\s*['"]([^'"]+)['"]/;

  let target = null;
  const m1 = tokenRe.exec(first.text);
  if (m1) target = decodeDoubleBase64(m1[1]);
  if (!target) {
    const m2 = plainRe.exec(first.text);
    if (m2 && m2[1].startsWith('http')) target = m2[1];
  }

  if (!target) {
    const $ = cheerio.load(first.text);
    const hop = ($('div.main h4 a').first().attr('href') || '').trim();
    if (!hop) return null;
    const hopUrl = hop.startsWith('http') ? hop : `${base}${hop}`;
    const hopRes = await fetchPage(hopUrl, { headers: vcloudHeaders(base), timeoutMs: 15000 });
    if (!hopRes) return null;
    const mh = tokenRe.exec(hopRes.text);
    if (mh) target = decodeDoubleBase64(mh[1]);
  }

  return target && target.startsWith('http') ? target : null;
}

async function vcloudServers(url) {
  const target = await vcloudTarget(url);
  if (!target) return [];
  const page = await fetchPage(target, {
    headers: vcloudHeaders(originOf(target)),
    timeoutMs: 15000,
  });
  if (!page) return [];

  const $ = cheerio.load(page.text);
  const out = [];
  const candidates = [];

  $('a[href]').each((_, el) => {
    const a = $(el);
    const href = (a.attr('href') || '').trim();
    if (!href.startsWith('http') || BUTTON_JUNK.test(href)) return;
    const label = a.text().replace(/\s+/g, ' ').trim();
    if (!label) return;
    const name = serverNameOf(label, href);
    if (name) candidates.push({ name, href });
  });

  const pxlMatch = /var\s+pxl\s*=\s*["']([^"']+)["']/.exec(page.text);
  if (pxlMatch && pxlMatch[1].startsWith('http') && pxlMatch[1].includes('pixeldrain')) {
    candidates.push({ name: 'PixelDrain', href: pxlMatch[1] });
  }

  await Promise.all(candidates.map((c) => addServer(out, c.name, c.href)));

  const dedup = new Map();
  for (const s of out) dedup.set(s.url, s);
  return [...dedup.values()];
}

async function hubcloudServers(url) {
  try {
    const res = await fetchWithTimeout(url, { headers: browserHeaders() }, 15000);
    if (!res || !res.ok) return [];
    const html = await res.text();
    const finalUrl = res.url || url;
    const $ = cheerio.load(html);

    const header = $('div.card-header').first().text().trim();
    if (/\.(zip|rar|7z)\s*$/i.test(header)) return [];

    let generate = null;
    $('a.btn, a[download]').each((_, el) => {
      if (generate) return;
      if (/generate/i.test($(el).text())) {
        generate = ($(el).attr('href') || '').trim();
      }
    });
    if (!generate) return [];

    const genUrl = generate.startsWith('http') ? generate : `${originOf(finalUrl)}${generate}`;
    const genRes = await fetchWithTimeout(genUrl, { headers: browserHeaders(finalUrl) }, 15000);
    if (!genRes || !genRes.ok) return [];
    const genHtml = await genRes.text();
    const $g = cheerio.load(genHtml);

    const out = [];
    const candidates = [];
    $g('a[href]').each((_, el) => {
      const a = $g(el);
      const href = (a.attr('href') || '').trim();
      if (!href.startsWith('http') || BUTTON_JUNK.test(href)) return;
      const label = a.text().replace(/\s+/g, ' ').trim();
      if (!label) return;
      const name = serverNameOf(label, href);
      if (name) candidates.push({ name, href });
    });

    await Promise.all(candidates.map((c) => addServer(out, c.name, c.href)));
    const dedup = new Map();
    for (const s of out) dedup.set(s.url, s);
    return [...dedup.values()];
  } catch {
    return [];
  }
}

function collectCookies(res, jar) {
  let setCookies = [];
  if (typeof res.headers.getSetCookie === 'function') {
    setCookies = res.headers.getSetCookie();
  } else {
    const raw = res.headers.get('set-cookie');
    if (raw) setCookies = raw.split(/,(?=\s*[^;,\s]+=)/);
  }
  for (const c of setCookies) {
    const pair = c.split(';')[0].trim();
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq), pair);
  }
}

async function vegadriveSkydrop(url) {
  try {
    const pageRes = await fetchWithTimeout(
      url,
      { headers: browserHeaders('https://nexdrive.beer/') },
      12000
    );
    if (!pageRes) return null;
    const base = originOf(pageRes.url || url);
    const token = url
      .replace(/^.*\/s\//, '')
      .split('?')[0]
      .split('#')[0]
      .replace(/^.*\/d\//, '')
      .split('/')[0];
    if (!token || token === url) return null;

    const jar = new Map();
    collectCookies(pageRes, jar);
    const cookieHeader = () => [...jar.values()].join('; ');

    const gateRes = await fetchWithTimeout(
      `${base}/d/${token}/skydrop`,
      {
        headers: browserHeaders(
          `${base}/s/${token}`,
          cookieHeader() ? { Cookie: cookieHeader() } : {}
        ),
      },
      12000
    );
    if (!gateRes || gateRes.status !== 200) return null;
    collectCookies(gateRes, jar);
    const gateText = await gateRes.text();

    const prepMatch = /["']([^"']*__vega_bridge\/prepare\/[^"']+)["']/.exec(gateText);
    if (!prepMatch) return null;
    const prepareUrl = prepMatch[1].replace(/\\\//g, '/');

    for (let i = 0; i < 4; i++) {
      const r = await fetchWithTimeout(
        prepareUrl,
        {
          headers: browserHeaders(`${base}/d/${token}/skydrop`, {
            Accept: 'application/json',
            ...(cookieHeader() ? { Cookie: cookieHeader() } : {}),
          }),
        },
        12000
      );
      if (!r) return null;
      collectCookies(r, jar);
      const parsed = await r.json().catch(() => null);
      if (r.status === 200 && (!parsed || parsed.ready !== true)) {
        await sleep(Math.min((parsed && parsed.retry_after_ms) || 2500, 3000));
        continue;
      }
      if (r.status !== 200) return null;
      break;
    }

    for (let i = 0; i < 3; i++) {
      const r = await fetchWithTimeout(
        `${base}/download-link/${token}/skydrop`,
        {
          headers: browserHeaders(`${base}/d/${token}/skydrop`, {
            Accept: 'application/json',
            ...(cookieHeader() ? { Cookie: cookieHeader() } : {}),
          }),
        },
        12000
      );
      if (!r) return null;
      const parsed = await r.json().catch(() => null);
      const link = (parsed && parsed.download_url) || '';
      if (r.status === 200 && link.startsWith('http')) {
        return { name: 'V-Drive', url: link, headers: {} };
      }
      if (r.status !== 202) return null;
      await sleep(Math.min((parsed && parsed.retry_after_ms) || 2500, 3000));
    }
  } catch {
    return null;
  }
  return null;
}

async function fastdlDirect(url) {
  try {
    const res = await fetchWithTimeout(url, { headers: browserHeaders() }, 12000);
    if (!res || !res.ok) return null;
    const text = await res.text();
    const reurl =
      (/var\s+reurl\s*=\s*"([^"]+)"/.exec(text) || [])[1] ||
      (/'(https:\/\/fastdl[^']*dl\.php\?link=[^']+)'/.exec(text) || [])[1];
    if (!reurl) return null;

    let carrier = reurl;
    const rMatch = /[?&]r=([A-Za-z0-9+/=_-]+)/.exec(reurl);
    if (rMatch) {
      try {
        carrier = base64Decode(rMatch[1]);
      } catch {
        carrier = reurl;
      }
    }

    const linkMatch = /link=(https?:\/\/[^&"']+)/.exec(carrier);
    if (!linkMatch) return null;
    const direct = decodeURIComponent(linkMatch[1]);
    return direct.startsWith('http') ? direct : null;
  } catch {
    return null;
  }
}

async function filepressTask(id, method, base) {
  try {
    const res = await fetchWithTimeout(
      `${base}/api/file/downlaod/`,
      {
        method: 'POST',
        headers: browserHeaders(`${base}/`, {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: base,
        }),
        body: JSON.stringify({ captchaValue: '', id, method }),
      },
      15000
    );
    if (!res || !res.ok) return null;
    const parsed = await res.json();
    if (!parsed.status || typeof parsed.data !== 'string' || !parsed.data.trim()) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

async function filepressFinal(taskId, base) {
  try {
    const res = await fetchWithTimeout(
      `${base}/api/file/downlaod2/`,
      {
        method: 'POST',
        headers: browserHeaders(`${base}/`, {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: base,
        }),
        body: JSON.stringify({ captchaValue: null, id: taskId, method: 'indexDownlaod' }),
      },
      18000
    );
    if (!res || !res.ok) return null;
    const parsed = await res.json();
    if (!parsed.status) return null;
    if (typeof parsed.data === 'string' && parsed.data.startsWith('http')) return parsed.data;
    if (Array.isArray(parsed.data)) {
      return parsed.data.find((x) => typeof x === 'string' && x.startsWith('http')) || null;
    }
    return null;
  } catch {
    return null;
  }
}

async function filepressDirect(url) {
  const m = /\/file\/([a-f0-9]{16,40})/.exec(url);
  if (!m) return null;
  const id = m[1];
  for (const base of ['https://new4.filepress.lat', 'https://filebee.xyz']) {
    const task = await filepressTask(id, 'indexDownlaod', base);
    if (task && /^[a-f0-9]{16,40}$/.test(task)) {
      const finalUrl = await filepressFinal(task, base);
      if (finalUrl) return finalUrl;
    }
  }
  return null;
}

async function gofileDirect(url) {
  const code = url.split('/').pop().split('#')[0].split('?')[0];
  if (!code) return null;
  try {
    const api = 'https://api.gofile.io';
    const accRes = await fetchWithTimeout(`${api}/accounts`, { method: 'POST' }, 10000);
    const accJson = await accRes.json();
    const token = accJson && accJson.data && accJson.data.token;
    if (!token) return null;

    let wt = null;
    try {
      const jsText = await (await fetchWithTimeout(`${api}/dist/js/global.js`, {}, 10000)).text();
      wt = (/appdata\.wt\s*=\s*["']([^"']+)["']/.exec(jsText) || [])[1] || null;
    } catch {
      wt = null;
    }

    const contentUrl = `${api}/contents/${code}?wt=${wt || token}`;
    const cRes = await fetchWithTimeout(
      contentUrl,
      { headers: { Authorization: `Bearer ${token}` } },
      12000
    );
    const cJson = await cRes.json();
    const children = cJson && cJson.data && cJson.data.children;
    if (!children) return null;

    let best = null;
    let bestSize = -1;
    for (const child of Object.values(children)) {
      if (!child || /\.(zip|rar|7z)\s*$/i.test(child.name || '')) continue;
      if (typeof child.link !== 'string' || !child.link.startsWith('http')) continue;
      if ((child.size || 0) > bestSize) {
        bestSize = child.size || 0;
        best = child.link;
      }
    }
    return best;
  } catch {
    return null;
  }
}

async function gpdlDirect(url) {
  let cur = url;
  try {
    for (let i = 0; i < 5; i++) {
      const res = await fetchWithTimeout(
        cur,
        { headers: browserHeaders(), redirect: 'manual' },
        10000
      );
      const loc = res.headers.get('location');
      if (!loc || res.status < 301 || res.status > 308) break;
      cur = loc.startsWith('http') ? loc : `${originOf(cur)}${loc}`;
    }
  } catch {
    return null;
  }
  const qs = cur.includes('?') ? cur.split('?').slice(1).join('?') : '';
  for (const pair of qs.split('&')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    if (pair.slice(0, idx) !== 'link') continue;
    const raw = pair.slice(idx + 1);
    const direct = raw.includes('%') ? decodeURIComponent(raw) : raw;
    return direct.startsWith('http') ? direct : null;
  }
  return null;
}

async function resolveHost(href) {
  if (!href || !href.startsWith('http') || DEAD_HOSTS.test(href)) return [];
  const host = hostOf(href);
  try {
    if (host.includes('vcloud')) return await vcloudServers(href);
    if (host.includes('vegadrive')) {
      const s = await vegadriveSkydrop(href);
      return s ? [s] : [];
    }
    if (host.includes('fastdl')) {
      const u = await fastdlDirect(href);
      return u ? [{ name: 'G-Direct', url: u, headers: {} }] : [];
    }
    if (host.includes('filebee') || host.includes('filepress') || host.includes('fpgo')) {
      const u = await filepressDirect(href);
      return u ? [{ name: 'Filepress', url: u, headers: {} }] : [];
    }
    if (host.includes('gofile')) {
      const u = await gofileDirect(href);
      return u ? [{ name: 'GoFile', url: u, headers: {} }] : [];
    }
    if (host.includes('gpdl')) {
      const u = await gpdlDirect(href);
      return u ? [{ name: '10Gbps', url: u, headers: {} }] : [];
    }
    if (host.includes('hubcloud')) return await hubcloudServers(href);
    return directServer(href);
  } catch {
    return [];
  }
}

const TRUSTED_CDN =
  /\.r2\.dev|\.r2\.cloudflarestorage\.com|pixeldrain\.dev\/api|googleusercontent\.com|video-downloads\.googleusercontent/i;

async function isAlive(url, headers = {}) {
  if (!url || !url.startsWith('http')) return false;
  if (TRUSTED_CDN.test(url) || verifiedUrls.has(url)) return true;
  try {
    const res = await fetchWithTimeout(
      url,
      { headers: browserHeaders(null, { ...headers, Range: 'bytes=0-1023' }), redirect: 'follow' },
      6000
    );
    const ok = res.status >= 200 && res.status < 400;
    if (ok) verifiedUrls.add(url);
    return ok;
  } catch {
    return false;
  }
}

// ============================================================================
// 6. Detail Page Parser (VegaSites.parseDetail)
// ============================================================================
function collectButtons($, scope, group) {
  const anchors = scope.is('a[href]') ? scope : scope.find('a[href]');
  anchors.each((_, el) => {
    const a = $(el);
    const href = (a.attr('href') || '').trim();
    if (!href.startsWith('http') || DETAIL_BUTTON_JUNK.test(href)) return;
    const label =
      a.find('button').first().text().replace(/\s+/g, ' ').trim() ||
      a.text().replace(/\s+/g, ' ').trim();
    if (!label) return;
    if (/batch|zip\b|\.rar|\.7z/i.test(label)) return;
    if (isServerLink(href)) {
      group.links.push({ label, href });
    }
  });
}

function parseDetail(html) {
  const $ = cheerio.load(html);
  const content = $('.entry-content, .post-content, article').first().length
    ? $('.entry-content, .post-content, article').first()
    : $.root();

  let h3Download = null;
  $('h3').each((_, el) => {
    if (h3Download) return;
    const txt = $(el).text().replace(/\s+/g, ' ').trim();
    if (/download/i.test(txt)) h3Download = txt;
  });

  const docTitle = $('title').first().text().trim();
  const rawTitle = h3Download || docTitle.split('~')[0].split('–')[0].trim();
  const title = cleanTitle(rawTitle || docTitle);
  if (!title) return null;

  const ogImg = $('meta[property="og:image"]').attr('content');
  const poster = ogImg ? posterFromUrl(ogImg) : null;
  const imdbId = (/imdb\.com\/title\/(tt\d+)/i.exec(html) || [])[1] || null;
  const yearMatch = /\((19\d{2}|20\d{2})\)/.exec(rawTitle);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

  let plot = '';
  content.find('h3, h4').each((_, el) => {
    if (plot) return;
    if (/synopsis|plot/i.test($(el).text())) {
      plot = $(el).next().text().trim();
    }
  });

  const imdbScoreMatch = /IMDb\s*(?:Rating)?\s*[:\-]?\s*(\d(?:\.\d)?)/i.exec(html);
  const imdbScore = imdbScoreMatch ? imdbScoreMatch[1] : null;

  const infoTags = [];
  let infoHead = null;
  content.find('h3, h4').each((_, el) => {
    if (!infoHead && /movie info|series info/i.test($(el).text())) infoHead = $(el);
  });
  if (infoHead) {
    let sib = infoHead.next();
    while (sib.length && !/^(h[2-4])$/i.test(sib[0].tagName || '') && !/synopsis/i.test(sib.text())) {
      const text = sib.text().replace(/\s+/g, ' ').trim();
      for (const field of ['Language', 'Quality', 'Format', 'Subtitle', 'Genre']) {
        const fm = new RegExp(`${field}\\s*:?\\s*([^|]{1,40})`, 'i').exec(text);
        if (fm && fm[1].trim() && fm[1].trim().length < 40) {
          infoTags.push(fm[1].trim());
        }
      }
      if (infoTags.length > 6) break;
      sib = sib.next();
    }
  }

  const seasons = [];
  const movieGroups = [];
  const skipHead = /info|synopsis|screenshot|comment|winding/i;
  const seasonMark = /season\s*(\d{1,2})|part\s*(\d{1,2})|\bS(\d{1,2})\b/i;
  const qualityMark = /\b(480p|720p|1080p|2160p|4K|60FPS)\b/i;

  function seasonNumOf(text) {
    const m = seasonMark.exec(text);
    if (!m) return null;
    return parseInt(m[1] || m[2] || m[3] || '1', 10);
  }

  function blockFor(num, label) {
    let found = seasons.find((s) => s.number === num);
    if (!found) {
      found = { title: label, number: num, groups: [] };
      seasons.push(found);
    }
    return found;
  }

  function groupsBelow(headEl, group) {
    let p = $(headEl).next();
    while (p.length && !/^h[1-5]$/i.test(p[0].tagName || '')) {
      collectButtons($, p, group);
      p = p.next();
    }
  }

  let openSeason = null;
  content.find('h1, h2, h3, h4, h5').each((_, headEl) => {
    const label = $(headEl).text().replace(/\s+/g, ' ').trim();
    if (!label || skipHead.test(label) || /download/i.test(label)) return;
    const num = seasonNumOf(label);
    const hasQuality = qualityMark.test(label);

    if (num !== null && hasQuality) {
      const block = blockFor(num, label);
      const group = { label, links: [] };
      groupsBelow(headEl, group);
      if (group.links.length) block.groups.push(group);
      openSeason = null;
    } else if (num !== null) {
      openSeason = blockFor(num, label);
    } else if (hasQuality) {
      const group = { label, links: [] };
      groupsBelow(headEl, group);
      if (!group.links.length) return;
      if (openSeason) openSeason.groups.push(group);
      else movieGroups.push(group);
    }
  });

  const validSeasons = seasons.filter((s) => s.groups.length > 0);
  const isSeries =
    validSeasons.length > 0 ||
    (movieGroups.length === 0 && looksLikeSeries(title)) ||
    looksLikeSeries(rawTitle);

  return {
    title,
    poster,
    year,
    plot,
    imdbId,
    imdbScore,
    infoTags: [...new Set(infoTags)].slice(0, 5),
    isSeries,
    movieGroups,
    seasons: validSeasons,
  };
}

const detailCache = new Map();
const detailInFlight = new Map();

async function fetchDetailByUrl(rawUrl) {
  await refreshDomains();
  const site = siteOf(rawUrl);
  if (!site) return null;
  const parsedUrl = new URL(rawUrl);
  const live = new URL(site.base);
  live.pathname = parsedUrl.pathname;
  live.search = parsedUrl.search;
  const liveUrl = live.href;

  const cached = detailCache.get(liveUrl);
  if (cached && Date.now() - cached.ts < 10 * 60 * 1000) return cached.data;

  if (detailInFlight.has(liveUrl)) return detailInFlight.get(liveUrl);

  const reqPromise = (async () => {
    const res = await retry(
      () => fetchPage(liveUrl, { referer: `${site.base}/`, timeoutMs: 18000 }),
      2,
      600
    );
    if (!res) return null;

    const detail = parseDetail(res.text);
    if (!detail) return null;
    detail.liveUrl = liveUrl;
    detailCache.set(liveUrl, { data: detail, ts: Date.now() });
    if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value);
    return detail;
  })();

  detailInFlight.set(liveUrl, reqPromise);
  try {
    return await reqPromise;
  } finally {
    detailInFlight.delete(liveUrl);
  }
}

// ============================================================================
// 7. Stream Extraction Engine
// ============================================================================
function langTagOf(label) {
  return /english with subtitles/i.test(label) ? 'English' : '';
}

function dvEncode(label) {
  return /\bDV\b|dolby|hybrid/i.test(label);
}

async function extractStreamsFromGroups(groups, episodeNum = null) {
  const claimed = new Set();
  const seenUrls = new Set();
  const streams = [];

  function targetsOf(page) {
    if (episodeNum !== null) {
      if (page.episodes.has(episodeNum)) return page.episodes.get(episodeNum);
      return page.episodes.size === 0 ? page.servers : [];
    }
    return page.servers;
  }

  async function offer(server, tier, lang, dv, groupLabel) {
    if (!server || !server.url || seenUrls.has(server.url)) return;
    seenUrls.add(server.url);

    const key = `${server.name}|${tier}|${lang}|${dv ? 'dv' : ''}`;
    if (claimed.has(key)) return;

    const ok = await isAlive(server.url, server.headers);
    if (!ok) return;
    if (claimed.has(key)) return;
    claimed.add(key);

    const extras = `${lang ? ` [${lang}]` : ''}${dv ? ' [DV]' : ''}`;
    const qText = tier > 0 ? `${tier}p` : 'HD';

    const streamObj = {
      name: `VegaMovies\n${qText}`,
      title: `${server.name} ${qText}${extras}\n${groupLabel}`,
      url: server.url,
      _quality: tier,
    };

    if (server.headers && Object.keys(server.headers).length > 0) {
      streamObj.behaviorHints = {
        notWebReady: false,
        proxyHeaders: { request: server.headers },
      };
    }

    streams.push(streamObj);
  }

  await runPool(groups, 5, async (group) => {
    const tier = qualityOf(group.label);
    const lang = langTagOf(group.label);
    const dv = dvEncode(group.label);
    const uniqueUrls = [...new Set(group.links.map((l) => l.href))];

    for (const url of uniqueUrls) {
      const page = await fetchDrivePage(url);
      if (!page) continue;

      const targets = targetsOf(page);
      await runPool(targets, 4, async ({ href }) => {
        if (/nexdrive/i.test(href)) {
          const nested = await fetchDrivePage(href);
          if (!nested) return;
          for (const inner of targetsOf(nested)) {
            const resolved = await resolveHost(inner.href);
            await Promise.all(resolved.map((s) => offer(s, tier, lang, dv, group.label)));
          }
        } else {
          const resolved = await resolveHost(href);
          await Promise.all(resolved.map((s) => offer(s, tier, lang, dv, group.label)));
        }
      });
    }
  });

  streams.sort((a, b) => (b._quality || 0) - (a._quality || 0));
  return streams.map(({ _quality, ...rest }) => rest);
}

// ============================================================================
// 8. Cinemeta IMDb Lookup (for Nuvio native tt... IDs)
// ============================================================================
function normalizeForMatch(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveImdbToDetail(type, imdbId, seasonNum = null) {
  const cinemetaType = type === 'series' ? 'series' : 'movie';
  let meta = null;
  try {
    const r = await fetchWithTimeout(
      `https://v3-cinemeta.strem.io/meta/${cinemetaType}/${imdbId}.json`,
      {},
      8000
    );
    if (r && r.ok) {
      const j = await r.json();
      meta = j && j.meta;
    }
  } catch {
    return null;
  }
  if (!meta || !meta.name) return null;

  const targetTitle = meta.name;
  const targetYear = meta.year ? String(meta.year).slice(0, 4) : null;

  await refreshDomains();
  const [vegaHits, rogHits] = await Promise.all([
    tsSearch(VEGA, targetTitle, 1),
    tsSearch(ROG, targetTitle, 1),
  ]);

  const seen = new Set();
  const candidates = [...vegaHits, ...rogHits].filter((c) => {
    if (seen.has(c._url)) return false;
    seen.add(c._url);
    return true;
  });
  if (!candidates.length) return null;

  const normTarget = normalizeForMatch(targetTitle);
  const scored = candidates.map((c) => {
    const normCand = normalizeForMatch(c.name);
    let score = 0;
    if (normCand === normTarget) score += 100;
    else if (normCand.includes(normTarget) || normTarget.includes(normCand)) score += 60;

    if (targetYear && c._rawTitle && c._rawTitle.includes(targetYear)) score += 30;
    if (type === 'series' && c.type === 'series') score += 20;
    if (type === 'movie' && c.type === 'movie') score += 20;
    if (seasonNum && new RegExp(`season\\s*0*${seasonNum}\\b|\\bS0*${seasonNum}\\b`, 'i').test(c._rawTitle || '')) {
      score += 25;
    }
    return { item: c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 4);

  let fallbackDetail = null;
  for (const { item } of top) {
    const detail = await fetchDetailByUrl(item._url);
    if (!detail) continue;
    if (detail.imdbId && detail.imdbId.toLowerCase() === imdbId.toLowerCase()) {
      return detail;
    }
    if (
      !detail.imdbId &&
      normalizeForMatch(detail.title.replace(/\s*\(\d{4}\).*$/, '')) === normTarget &&
      (!targetYear || String(detail.year) === targetYear) &&
      detail.isSeries === (type === 'series')
    ) {
      fallbackDetail ||= detail;
    }
  }

  return fallbackDetail;
}

// ============================================================================
// 9. Public Addon Handlers (Catalog, Meta, Stream, StreamContext)
// ============================================================================
const catalogCache = new Map();

async function cachedCatalogPage(key, loader) {
  const cached = catalogCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.promise;
  const entry = { ts: Date.now(), promise: null };
  entry.promise = loader()
    .then((items) => {
      if (!items.length) catalogCache.delete(key);
      return items;
    })
    .catch((err) => {
      catalogCache.delete(key);
      throw err;
    });
  catalogCache.set(key, entry);
  if (catalogCache.size > 200) catalogCache.delete(catalogCache.keys().next().value);
  return entry.promise;
}

async function catalogAtOffset(skip, loader) {
  let remaining = skip;
  const seenPages = new Set();
  for (let page = 1; page <= 500; page++) {
    const cards = await loader(page);
    if (!cards.length) return [];
    const signature = JSON.stringify(cards.map((item) => item.id));
    if (seenPages.has(signature)) return [];
    seenPages.add(signature);
    if (remaining < cards.length) return cards.slice(remaining);
    remaining -= cards.length;
  }
  return [];
}

async function getCatalog(type, id, extra = {}) {
  const row = CATALOG_ROWS.find((r) => r.id === id && r.type === type);
  if (!row) return { metas: [] };
  const skip = Number(extra.skip || 0);
  if (!Number.isSafeInteger(skip) || skip < 0 || skip > 10000) return { metas: [] };
  await refreshDomains();

  if (extra.search && extra.search.trim()) {
    const query = extra.search.trim();
    const merged = await catalogAtOffset(skip, (page) =>
      cachedCatalogPage(
        JSON.stringify(['search', VEGA.base, ROG.base, query, page]),
        async () => {
          const results = await Promise.all(ALL_SITES.map((site) => tsSearch(site, query, page)));
          return [...new Map(results.flat().map((item) => [item.id, item])).values()];
        }
      )
    );
    return { metas: merged.map(({ _url, _rawTitle, ...meta }) => meta) };
  }

  const site = ALL_SITES.find((s) => s.id === row.siteId);
  if (!site) return { metas: [] };

  const cards = await catalogAtOffset(skip, (page) =>
    cachedCatalogPage(JSON.stringify([site.base, row.path, page]), () =>
      catalogPage(site, row.path, page)
    )
  );

  return {
    metas: cards.map(({ _url, _rawTitle, ...meta }) => meta),
  };
}

async function getMeta(type, id) {
  const decoded = decodeVegaId(id);
  if (!decoded) return { meta: null };

  const detail = await fetchDetailByUrl(decoded.url);
  if (!detail) return { meta: null };

  const urlSeasonMatch = /season\s*-?\s*0*(\d{1,2})/i.exec(detail.liveUrl);
  const fallbackSeason = urlSeasonMatch ? parseInt(urlSeasonMatch[1], 10) : 1;
  const baseVegaId = encodeVegaId(decoded.url);

  const meta = {
    id: baseVegaId,
    type: detail.isSeries ? 'series' : 'movie',
    name: detail.title,
    poster: detail.poster || undefined,
    background: detail.poster || undefined,
    description: detail.plot || undefined,
    releaseInfo: detail.year ? String(detail.year) : undefined,
    imdbRating: detail.imdbScore || undefined,
    genres: detail.infoTags.length ? detail.infoTags : undefined,
  };

  if (detail.isSeries) {
    const seasonBlocks =
      detail.seasons.length > 0
        ? detail.seasons
        : [{ title: detail.title, number: fallbackSeason, groups: detail.movieGroups }];

    const videos = [];
    await runPool(seasonBlocks, 3, async (season) => {
      if (!season.groups.length) return;
      const probeUrl = season.groups.flatMap((g) => g.links.map((l) => l.href))[0];
      const probe = probeUrl ? await fetchDrivePage(probeUrl) : null;
      const epNums =
        probe && probe.episodes.size > 0
          ? [...probe.episodes.keys()].sort((a, b) => a - b)
          : [];

      if (!epNums.length) {
        videos.push({
          id: `${baseVegaId}:${season.number}:1`,
          title: `Season ${season.number} Pack`,
          season: season.number,
          episode: 1,
        });
      } else {
        for (const n of epNums) {
          videos.push({
            id: `${baseVegaId}:${season.number}:${n}`,
            title: `Episode ${n}`,
            season: season.number,
            episode: n,
          });
        }
      }
    });

    videos.sort((a, b) => a.season - b.season || a.episode - b.episode);
    meta.videos = videos;
  }

  return { meta };
}

async function getStreams(type, id) {
  let detail = null;
  let seasonNum = null;
  let episodeNum = null;

  if (id.startsWith('vega:')) {
    const decoded = decodeVegaId(id);
    if (!decoded) return { streams: [] };
    seasonNum = decoded.season;
    episodeNum = decoded.episode;
    detail = await fetchDetailByUrl(decoded.url);
  } else if (id.startsWith('tt')) {
    const parts = id.split(':');
    const imdbId = parts[0];
    seasonNum = parts[1] ? parseInt(parts[1], 10) : null;
    episodeNum = parts[2] ? parseInt(parts[2], 10) : null;
    detail = await resolveImdbToDetail(type, imdbId, seasonNum);
  }

  if (!detail) return { streams: [] };

  let targetGroups = [];
  if (type === 'series' || seasonNum !== null) {
    if (detail.seasons.length > 0) {
      const matchedSeason =
        seasonNum !== null ? detail.seasons.find((s) => s.number === seasonNum) : detail.seasons[0];
      targetGroups = matchedSeason ? matchedSeason.groups : [];
    } else {
      targetGroups = detail.movieGroups;
    }
  } else {
    targetGroups =
      detail.movieGroups.length > 0
        ? detail.movieGroups
        : detail.seasons[0]
          ? detail.seasons[0].groups
          : [];
  }

  if (!targetGroups.length) return { streams: [] };

  const streams = await extractStreamsFromGroups(targetGroups, episodeNum);
  return { streams };
}

// Multi-server aggregator (HDHub4u & future providers) ke liye metadata context
async function getStreamContext(id) {
  const decoded = decodeVegaId(id);
  if (!decoded) return null;
  const detail = await fetchDetailByUrl(decoded.url);
  if (!detail) return null;
  const cleanName = detail.title.replace(/\s*\(\d{4}\).*$/, '').trim();
  return {
    title: cleanName || detail.title,
    year: detail.year ? String(detail.year) : null,
    imdbId: detail.imdbId || null,
  };
}

module.exports = {
  getCatalog,
  getMeta,
  getStreams,
  getStreamContext,
};
