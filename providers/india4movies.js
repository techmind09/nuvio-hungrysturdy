const cheerio = require('cheerio');

const MAIN_URL = 'https://go4.india4movies.click';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchWithTimeout(url, options = {}, timeoutMs = 11000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function headers(referer = `${MAIN_URL}/`) {
  return { 'User-Agent': UA, Referer: referer };
}

function fixUrl(href, base = MAIN_URL) {
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

function extractQuality(text) {
  const s = String(text || '');
  if (/2160|4k/i.test(s)) return 2160;
  if (/1080/i.test(s)) return 1080;
  if (/720/i.test(s)) return 720;
  if (/480/i.test(s)) return 480;
  if (/360/i.test(s)) return 360;
  return 0;
}

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pushStream(out, seen, serverName, url, referer, quality, extraLabel = '') {
  if (!url || !url.startsWith('http') || seen.has(url)) return;
  seen.add(url);
  const q = quality || extractQuality(url) || 1080;
  const qLabel = q > 0 ? `${q}p` : 'HD';
  out.push({
    name: `India4Movies\n${qLabel}`,
    title: `${serverName} (${qLabel})${extraLabel ? `\n${extraLabel}` : ''}`,
    url,
    behaviorHints: referer
      ? { notWebReady: false, proxyHeaders: { request: { Referer: referer, 'User-Agent': UA } } }
      : undefined,
  });
}

async function extractDlInstant(url, referer, out, seen, label = '') {
  try {
    const res = await fetchWithTimeout(url, { headers: headers(referer), redirect: 'follow' }, 10000);
    if (!res.ok) return;
    const html = await res.text();
    const finalUrl = res.url || url;
    const baseHost = new URL(finalUrl).origin;

    const tMatch = /"t"\s*:\s*"([^"]+)"/.exec(html);
    if (!tMatch) return;
    const apiPath = (/"api"\s*:\s*"([^"]+)"/.exec(html) || [])[1] || '/api.php';
    const apiUrl = `${baseHost}${apiPath}?a=prepare&t=${tMatch[1]}`;

    const apiRes = await fetchWithTimeout(apiUrl, { headers: headers(finalUrl) }, 10000);
    if (!apiRes.ok) return;
    const apiText = await apiRes.text();

    const urlMatch = /"url"\s*:\s*"([^"]+)"/.exec(apiText);
    if (!urlMatch) return;
    const directUrl = urlMatch[1].replace(/\\\//g, '/');
    const fileName =
      (/"name"\s*:\s*"([^"]+)"/.exec(apiText) || [])[1] ||
      (/<title>(.*?)<\/title>/i.exec(html) || [])[1] ||
      label;

    pushStream(
      out,
      seen,
      'Instant 10Gbps',
      directUrl,
      finalUrl,
      extractQuality(fileName) || extractQuality(label),
      label
    );
  } catch {
    // ignore
  }
}

async function extractWatch(watchUrl, fallbackQuality, out, seen, label = '') {
  try {
    const res = await fetchWithTimeout(watchUrl, { headers: headers(watchUrl) }, 10000);
    if (!res.ok) return;
    const html = await res.text();
    const title = (/<title>(.*?)<\/title>/i.exec(html) || [])[1] || '';
    const q = fallbackQuality || extractQuality(title) || extractQuality(label);

    const s1 = (/const\s+streamSrc1\s*=\s*"([^"]+)"/.exec(html) || [])[1];
    const s2 = (/const\s+streamSrc2\s*=\s*"([^"]+)"/.exec(html) || [])[1];
    if (s1) pushStream(out, seen, 'MultiCloud Stream 1', s1, watchUrl, q, label);
    if (s2 && s2 !== s1) pushStream(out, seen, 'MultiCloud Stream 2', s2, watchUrl, q, label);
  } catch {
    // ignore
  }
}

async function extractMultiCloud(viewUrl, label, out, seen, depth = 0) {
  if (depth > 2) return;
  const low = viewUrl.toLowerCase();
  if (low.includes('/watch/')) return extractWatch(viewUrl, extractQuality(label), out, seen, label);
  if (low.includes('reqinstant.') || low.includes('dlinstant.')) {
    return extractDlInstant(viewUrl, MAIN_URL, out, seen, label);
  }

  try {
    const res = await fetchWithTimeout(viewUrl, { headers: headers(`${MAIN_URL}/`) }, 10000);
    if (!res.ok) return;
    const $ = cheerio.load(await res.text());
    const fileName = $('div.file-icon-name').first().text().trim();
    const quality = extractQuality(fileName) || extractQuality(label);

    const btns = [];
    $('a.premium-btn').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (href && href !== '#') btns.push(fixUrl(href, viewUrl));
    });

    await Promise.all(
      btns.slice(0, 6).map((href) => {
        const hLow = href.toLowerCase();
        if (hLow.includes('/watch/')) return extractWatch(href, quality, out, seen, label);
        if (hLow.includes('multidownload.')) {
          pushStream(out, seen, 'Turbo R2', href, viewUrl, quality, label);
          return Promise.resolve();
        }
        if (hLow.includes('reqinstant.') || hLow.includes('dlinstant.')) {
          return extractDlInstant(href, viewUrl, out, seen, label);
        }
        if (hLow.includes('multicloudlinks.com/view/') && href !== viewUrl) {
          return extractMultiCloud(href, label, out, seen, depth + 1);
        }
        return Promise.resolve();
      })
    );
  } catch {
    // ignore
  }
}

async function searchIndia4(query) {
  const pathEnc = encodeURIComponent(query).replace(/%20/g, '%20');
  const urls = [
    `${MAIN_URL}/search/${pathEnc}/`,
    `${MAIN_URL}/?s=${encodeURIComponent(query)}`,
  ];

  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { headers: headers() }, 9000);
      if (!res.ok) continue;
      const $ = cheerio.load(await res.text());
      const items = [];
      $('div.posts-wrapper article, article.post').each((_, el) => {
        const art = $(el);
        const linkEl =
          art.find('h2.blog-entry-title a').first().length
            ? art.find('h2.blog-entry-title a').first()
            : art.find('div.nv-post-thumbnail-wrap a').first();
        const href = linkEl.attr('href');
        const fullTitle = linkEl.text().trim() || (linkEl.attr('aria-label') || '').trim();
        if (!href || !fullTitle) return;
        const classes = art.attr('class') || '';
        const isSeries =
          /category-web-series|category-tv-show|category-webtv|movie_type-tv-series/i.test(classes) ||
          /season|\[ep\s*\d+/i.test(fullTitle);
        items.push({
          rawTitle: fullTitle,
          cleanTitle: fullTitle.split('(')[0].trim() || fullTitle,
          url: fixUrl(href),
          isSeries,
        });
      });
      if (items.length) return items;
    } catch {
      // try fallback
    }
  }
  return [];
}

async function getStreamsForTitle({ type, title, year, season = null, episode = null }) {
  if (!title) return [];
  const candidates = await searchIndia4(title);
  if (!candidates.length) return [];

  const normTarget = normalize(title);
  const scored = candidates
    .map((c) => {
      let score = 0;
      const normCand = normalize(c.cleanTitle);
      if (normCand === normTarget) score += 100;
      else if (normCand.includes(normTarget) || normTarget.includes(normCand)) score += 60;
      if (year && c.rawTitle.includes(String(year))) score += 30;
      if ((type === 'series') === c.isSeries) score += 20;
      if (season && new RegExp(`season\\s*0*${season}\\b|\\bS0*${season}\\b`, 'i').test(c.rawTitle)) {
        score += 25;
      }
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);

  const match = scored[0] && scored[0].score >= 55 ? scored[0].c : null;
  if (!match) return [];

  let html = '';
  try {
    const res = await fetchWithTimeout(match.url, { headers: headers() }, 10000);
    if (!res.ok) return [];
    html = await res.text();
  } catch {
    return [];
  }

  const $ = cheerio.load(html);
  const buttons = [];
  $('div.mp-section a.mp-btn').each((_, el) => {
    const a = $(el);
    const href = (a.attr('href') || '').trim();
    const label = a.text().trim();
    if (!href || href === '#' || /encoding process/i.test(label)) return;
    buttons.push({ url: fixUrl(href, match.url), label });
  });
  if (!buttons.length) return [];

  let targetLinks = buttons;

  if (type === 'series') {
    const targetEp = Number(episode || 1);
    const epTargets = [];

    const viewButtons = buttons.filter((b) => /multicloudlinks\.com\/view\//i.test(b.url));
    await Promise.all(
      viewButtons.slice(0, 4).map(async (btn) => {
        try {
          const r = await fetchWithTimeout(btn.url, { headers: headers(match.url) }, 9000);
          if (!r.ok) return;
          const $v = cheerio.load(await r.text());

          // Format 1: directory list
          const dirItems = $v('div.directory-list a.dir-item');
          if (dirItems.length) {
            dirItems.each((idx, item) => {
              const epHref = ($v(item).attr('href') || '').trim();
              if (!epHref || epHref === '#') return;
              const epName =
                $v(item).find('span.dir-text, div.dir-name').text().trim() || `Episode ${idx + 1}`;
              const m = /(?:Episode|Ep|E)[\s._-]*(\d+)/i.exec(epName);
              const epNum = m ? parseInt(m[1], 10) : idx + 1;
              if (epNum === targetEp) {
                epTargets.push({ url: fixUrl(epHref, btn.url), label: `${btn.label} • ${epName}` });
              }
            });
            return;
          }

          // Format 2: premium buttons
          $v('a.premium-btn').each((idx, aEl) => {
            const a = $v(aEl);
            const epHref = (a.attr('href') || '').trim();
            if (!epHref || epHref === '#') return;
            const epName = a.find('div.btn-text-wrapper').text().trim() || a.text().trim();
            if (!/\/view\//i.test(epHref) && !/(?:Episode|Ep)\s*\d+/i.test(epName)) return;
            const m = /(?:Episode|Ep|E)[\s._-]*(\d+)/i.exec(epName);
            const epNum = m ? parseInt(m[1], 10) : idx + 1;
            if (epNum === targetEp) {
              epTargets.push({ url: fixUrl(epHref, btn.url), label: `${btn.label} • ${epName}` });
            }
          });
        } catch {
          // ignore
        }
      })
    );

    // Format 3: direct episode buttons on post
    if (!epTargets.length) {
      for (const btn of buttons) {
        const m = /(?:Episode|Ep)[\s._-]*(\d+)/i.exec(btn.label);
        if (m && parseInt(m[1], 10) === targetEp) epTargets.push(btn);
      }
    }

    targetLinks = epTargets;
  }

  if (!targetLinks.length) return [];

  const out = [];
  const seen = new Set();

  await Promise.all(
    targetLinks.slice(0, 5).map(({ url, label }) => {
      if (/multicloudlinks\.com/i.test(url)) {
        return extractMultiCloud(url, label, out, seen);
      }
      if (/dlinstant\.xyz|reqinstant\./i.test(url)) {
        return extractDlInstant(url, match.url, out, seen, label);
      }
      return Promise.resolve();
    })
  );

  return out;
}

module.exports = {
  name: 'India4Movies',
  getStreamsForTitle,
};
