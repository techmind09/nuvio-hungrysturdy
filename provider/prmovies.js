const cheerio = require('cheerio');

const MIRROR_DOMAINS = [
  'https://prmovies.style',
  'https://prmovies.com.cv',
  'https://prmovies.kids',
  'https://prmovies.coupons',
  'https://prmovies.com',
];

const UA =
  'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.82 Mobile Safari/537.36';

let activeDomain = MIRROR_DOMAINS[0];

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function browserHeaders(referer = null) {
  const h = {
    'User-Agent': UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    Cookie: 'domain-alert=1',
  };
  if (referer) h.Referer = referer;
  return h;
}

function isCfPage(status, body) {
  if (status === 403 || status === 503) return true;
  const low = String(body || '').toLowerCase();
  return low.includes('just a moment...') || low.includes('cdn-cgi/challenge-platform');
}

async function fetchSingle(url, referer = null) {
  try {
    const res = await fetchWithTimeout(
      url,
      { headers: browserHeaders(referer), redirect: 'follow' },
      9000
    );
    const text = await res.text();
    if (res.ok && !isCfPage(res.status, text)) return text;
  } catch {
    // ignore
  }
  return null;
}

async function getPageWithMirrors(pathOrUrl, referer = null) {
  const matched = MIRROR_DOMAINS.find((d) => pathOrUrl.toLowerCase().startsWith(d.toLowerCase()));
  if (!matched && pathOrUrl.startsWith('http')) {
    return fetchSingle(pathOrUrl, referer);
  }
  const suffix = matched ? pathOrUrl.slice(matched.length) : pathOrUrl;
  const candidates = [...new Set([activeDomain, ...MIRROR_DOMAINS])];

  for (const domain of candidates) {
    const html = await fetchSingle(`${domain}${suffix}`, referer);
    if (html) {
      activeDomain = domain;
      return html;
    }
  }
  return null;
}

function fixUrl(href, base = activeDomain) {
  if (!href) return '';
  if (href.startsWith('http')) return href;
  if (href.startsWith('//')) return `https:${href}`;
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveSpeedostream(embedUrl, label, out, seen) {
  const clean = fixUrl(embedUrl);
  if (!clean.startsWith('http')) return false;
  let host = 'speedostream1.com';
  try {
    host = new URL(clean).host || host;
  } catch {
    // keep default
  }
  const referer = `https://${host}/`;
  const text = await fetchSingle(clean, referer);
  if (!text || /embeds disabled/i.test(text)) return false;

  const m3u8 =
    (/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/.exec(text) || [])[1] ||
    (/sources\s*:\s*\[\s*\{?\s*file\s*:\s*["']([^"']+)["']/.exec(text) || [])[1];
  if (!m3u8 || !m3u8.startsWith('http') || seen.has(m3u8)) return false;
  seen.add(m3u8);

  out.push({
    name: 'Prmovies\nHD',
    title: `${label.slice(0, 40) || 'Prmovies'} [HLS]`,
    url: m3u8,
    behaviorHints: {
      notWebReady: true,
      proxyHeaders: { request: { 'User-Agent': UA, Referer: referer } },
    },
  });
  return true;
}

async function resolveVidsrc(embedUrl, referer, out, seen) {
  const clean = fixUrl(embedUrl);
  if (!clean.startsWith('http')) return false;
  const html1 = await fetchSingle(clean, referer);
  if (!html1) return false;

  const $1 = cheerio.load(html1);
  const src = ($1('iframe[src]').first().attr('src') || '').trim();
  const playerUrl = fixUrl(src, clean);
  if (!playerUrl.startsWith('http')) return false;

  const html2 = await fetchSingle(playerUrl, clean);
  if (!html2) return false;

  const m3u8 =
    (/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/.exec(html2) || [])[1] ||
    (/file["']?\s*["']?["']?([^"']+\.m3u8[^"']*)["']/.exec(html2) || [])[1] ||
    (/https:[^"' ]+\.m3u8[^"' ]*/.exec(html2) || [])[0];
  if (!m3u8 || !m3u8.startsWith('http') || seen.has(m3u8)) return false;
  seen.add(m3u8);

  out.push({
    name: 'Prmovies\nHD',
    title: 'Prmovies • VidSrc [HLS]',
    url: m3u8,
    behaviorHints: {
      notWebReady: true,
      proxyHeaders: { request: { 'User-Agent': UA, Referer: playerUrl } },
    },
  });
  return true;
}

async function getStreamsForTitle({ type, title, year, season = null, episode = null }) {
  if (!title) return [];

  const searchHtml = await getPageWithMirrors(
    `/?s=${encodeURIComponent(title.trim()).replace(/%20/g, '+')}`
  );
  if (!searchHtml) return [];

  const $s = cheerio.load(searchHtml);
  const candidates = [];
  $s('.ml-item').each((_, el) => {
    const card = $s(el);
    const a = card.find('a.ml-mask').first();
    const href = fixUrl(a.attr('href'));
    const cardTitle = (
      a.attr('oldtitle') ||
      a.attr('title') ||
      card.find('.mli-info h2').text() ||
      card.find('img.mli-thumb').attr('alt') ||
      ''
    ).trim();
    if (!href || !cardTitle) return;
    const isSeries =
      /\/series\//i.test(href) || /\bseason\s*\d|\bepisode\s*\d|\bs\d{1,2}\b/i.test(cardTitle);
    candidates.push({ title: cardTitle, url: href, isSeries });
  });

  if (!candidates.length) return [];

  const normTarget = normalize(title);
  const scored = candidates
    .map((c) => {
      let score = 0;
      const cleanCand = normalize(c.title.replace(/\(\d{4}\).*$/, ''));
      if (cleanCand === normTarget) score += 100;
      else if (cleanCand.includes(normTarget) || normTarget.includes(cleanCand)) score += 60;
      if (year && c.title.includes(String(year))) score += 30;
      if ((type === 'series') === c.isSeries) score += 20;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);

  const match = scored[0] && scored[0].score >= 55 ? scored[0].c : null;
  if (!match) return [];

  let pageUrl = match.url;
  let html = await getPageWithMirrors(pageUrl);
  if (!html) return [];

  // Series episode page lookup
  if (type === 'series' && /\/series\//i.test(pageUrl)) {
    const $ser = cheerio.load(html);
    const targetS = Number(season || 1);
    const targetE = Number(episode || 1);
    let epUrl = null;

    $ser('#seasons .tvseason').each((_, sEl) => {
      if (epUrl) return;
      const sTitle = $ser(sEl).find('.les-title strong').text() || 'Season 1';
      const sm = /\bseason\s*(\d+)/i.exec(sTitle);
      const sNum = sm ? parseInt(sm[1], 10) : 1;
      if (sNum !== targetS) return;

      $ser(sEl)
        .find('.les-content a[href]')
        .each((__, aEl) => {
          if (epUrl) return;
          const lbl = $ser(aEl).text().trim();
          const em = /\bepisode\s*[-:]?\s*(\d+)/i.exec(lbl);
          if (em && parseInt(em[1], 10) === targetE) {
            epUrl = fixUrl($ser(aEl).attr('href'));
          }
        });
    });

    if (epUrl) {
      pageUrl = epUrl;
      html = await getPageWithMirrors(pageUrl, match.url);
      if (!html) return [];
    }
  }

  const $ = cheerio.load(html);
  const out = [];
  const seen = new Set();

  const tabLabels = new Map();
  $('.player_nav .idTabs li').each((_, li) => {
    const anchor = $(li).find('a[href^="#"]').first();
    const tabId = (anchor.attr('href') || '').replace(/^#/, '');
    const lbl = $(li).find('.les-content').text().trim();
    if (tabId && lbl) tabLabels.set(tabId, lbl);
  });

  const tasks = [];
  $('#player2 iframe[src], #content-embed iframe[src], div.movieplay iframe[src]').each((_, el) => {
    const src = ($(el).attr('src') || '').trim();
    if (!src) return;
    if (/vidsrc/i.test(src)) {
      tasks.push(resolveVidsrc(src, pageUrl, out, seen));
    } else if (/speedostream/i.test(src) && src.includes('embed-')) {
      const parentTab = $(el)
        .parents()
        .toArray()
        .find((p) => (p.attribs && p.attribs.id || '').startsWith('tab'));
      const lbl = (parentTab && tabLabels.get(parentTab.attribs.id)) || 'Prmovies';
      tasks.push(resolveSpeedostream(src, lbl, out, seen));
    }
  });

  await Promise.all(tasks);

  if (!out.length) {
    const dlTasks = [];
    $('#list-downloads a[href*="speedostream"]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (!href || href.includes('embed-')) return;
      const lbl = $(el).find('.serv_tit').text().trim() || 'Prmovies';
      dlTasks.push(resolveSpeedostream(href, `${lbl} • Download`, out, seen));
    });
    await Promise.all(dlTasks);
  }

  return out;
}

module.exports = {
  name: 'Prmovies',
  getStreamsForTitle,
};
