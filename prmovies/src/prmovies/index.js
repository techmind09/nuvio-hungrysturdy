const cheerio = require("cheerio-without-node-native");

const TMDB_API_KEY = "YOUR_TMDB_API_KEY"; // Apna TMDB v3 API key yahan daalein

const MIRROR_DOMAINS = [
  "https://prmovies.com.cv",
  "https://prmovies.kids",
  "https://prmovies.coupons",
  "https://prmovies.com",
];

let mainUrl = "https://prmovies.coupons";

const USER_AGENT =
  "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.82 Mobile Safari/537.36";

const BROWSER_HEADERS = {
  "User-Agent": USER_AGENT,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Cookie:
    "_ga=GA1.1.1629448397.1794059276; domain-alert=1; fpestid=qKEJFcR_c3RLFa6Kn--eeRQW2dShUUkgk5lB1Hx76DaGCwYwnn5wDmCy7qWmMUlFPnD5Zw; _ga_7BWGJ9MXSS=GS2.1.s1794059275$o1$g1$t1794059680$j60$l0$h0",
};

// Hermes-safe URL helpers
function getHost(url, fallback = "speedostream1.com") {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  return m ? m[1] : fallback;
}

function fixUrl(url, base = mainUrl) {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return "https:" + trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanBase = base.replace(/\/+$/, "");
  return trimmed.startsWith("/") ? cleanBase + trimmed : cleanBase + "/" + trimmed;
}

function normalizeTitle(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/\b(19|20)\d{2}\b/g, "")
    .replace(/\b(hindi|dubbed|dual audio|full movie|hd|web-dl|480p|720p|1080p)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Single URL fetch
async function fetchSingleUrl(targetUrl, referer = null) {
  try {
    const headers = Object.assign({}, BROWSER_HEADERS);
    if (referer) headers.Referer = referer;

    const res = await fetch(targetUrl, { method: "GET", headers });
    if (res.status >= 200 && res.status < 300) {
      return await res.text();
    }
    return null;
  } catch (e) {
    return null;
  }
}

// Mirror-fallback page fetch (Cloudstream getPage ka equivalent)
async function getPage(url, referer = null) {
  const lower = url.toLowerCase();
  const matchedDomain = MIRROR_DOMAINS.find((d) =>
    lower.startsWith(d.toLowerCase())
  );

  if (!matchedDomain) {
    return await fetchSingleUrl(url, referer);
  }

  const candidates = Array.from(
    new Set([mainUrl.replace(/\/+$/, ""), ...MIRROR_DOMAINS])
  );
  const pathSuffix = url.slice(matchedDomain.length);

  for (const domain of candidates) {
    const candidateUrl = domain + pathSuffix;
    const html = await fetchSingleUrl(candidateUrl, referer);
    if (html) {
      if (mainUrl !== domain) mainUrl = domain;
      return html;
    }
  }
  return null;
}

// TMDB metadata fetch (title + year nikalne ke liye)
async function getTmdbInfo(tmdbId, mediaType) {
  const type = mediaType === "tv" ? "tv" : "movie";
  const url = `https://api.themoviedb.org/3/${type}/${tmdbId}?api_key=${TMDB_API_KEY}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const title = data.title || data.name || data.original_title || data.original_name;
  const dateStr = data.release_date || data.first_air_date || "";
  const year = dateStr ? parseInt(dateStr.slice(0, 4), 10) : null;
  return { title, year };
}

// Search & parse .ml-item cards
async function searchPrmovies(query) {
  const searchUrl = `${mainUrl}/?s=${encodeURIComponent(query.trim()).replace(/%20/g, "+")}`;
  const html = await getPage(searchUrl);
  if (!html) return [];

  const $ = cheerio.load(html);
  const items = [];

  $(".ml-item").each((_, el) => {
    const card = $(el);
    const a = card.find("a.ml-mask").first();
    if (!a.length) return;

    const url = fixUrl(a.attr("href"));
    if (!url) return;

    const title = (
      a.attr("oldtitle") ||
      a.attr("title") ||
      card.find(".mli-info h2").first().text() ||
      card.find("img.mli-thumb").first().attr("alt") ||
      ""
    ).trim();

    if (!title) return;

    const isSeries =
      /\/series\//i.test(url) ||
      /\bseason\s*\d|\bepisode\s*\d|\bs\d{1,2}\b/i.test(title);

    items.push({ title, url, isSeries });
  });

  return items;
}

// Best matching movie/series pick karna
function pickBestMatch(items, targetTitle, targetYear, mediaType) {
  const wantSeries = mediaType === "tv";
  const normTarget = normalizeTitle(targetTitle);

  let best = null;
  let bestScore = -1;

  for (const item of items) {
    let score = 0;
    const normItem = normalizeTitle(item.title);

    if (normItem === normTarget) score += 100;
    else if (normItem.includes(normTarget) || normTarget.includes(normItem)) score += 60;

    if (targetYear && item.title.includes(String(targetYear))) score += 30;
    if (wantSeries && item.isSeries) score += 25;
    if (!wantSeries && !item.isSeries) score += 25;

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return bestScore >= 60 ? best : items[0] || null;
}

// Series page se exact season/episode link nikalna
async function resolveEpisodeUrl(seriesUrl, seasonNum, episodeNum) {
  const html = await getPage(seriesUrl);
  if (!html) return null;

  const $ = cheerio.load(html);
  let matchedUrl = null;

  $("#seasons .tvseason").each((_, el) => {
    if (matchedUrl) return;
    const tvseason = $(el);
    const seasonTitle = tvseason.find(".les-title strong").first().text() || "Season 1";
    const sMatch = seasonTitle.match(/\bseason\s*(\d+)/i);
    const season = sMatch ? parseInt(sMatch[1], 10) : 1;

    if (season !== Number(seasonNum)) return;

    tvseason.find(".les-content a[href]").each((__, aEl) => {
      if (matchedUrl) return;
      const a = $(aEl);
      const href = fixUrl(a.attr("href"));
      const label = a.text().trim();
      const epMatch = label.match(/\bepisode\s*[-:]?\s*(\d+)/i);
      const epNum = epMatch ? parseInt(epMatch[1], 10) : 0;

      if (epNum === Number(episodeNum) && href) {
        matchedUrl = href;
      }
    });
  });

  // Agar #seasons block nahi mila toh series page ko hi fallback use karein
  return matchedUrl || seriesUrl;
}

// Speedostream extractor
async function resolveSpeedostream(embedUrl, label) {
  const clean = fixUrl(embedUrl);
  if (!clean) return null;

  const host = getHost(clean, "speedostream1.com");
  const referer = `https://${host}/`;
  const text = await getPage(clean, referer);
  if (!text || /embeds disabled/i.test(text)) return null;

  const m1 = text.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  const m2 = text.match(/sources\s*:\s*\[\s*\{?\s*file\s*:\s*["']([^"']+)["']/);
  const m3u8 = (m1 && m1[1]) || (m2 && m2[1]);
  if (!m3u8) return null;

  return {
    name: "Prmovies",
    title: (label || "Prmovies").slice(0, 40),
    url: m3u8,
    quality: "Unknown",
    headers: {
      "User-Agent": USER_AGENT,
      Referer: referer,
    },
  };
}

// Vidsrc extractor
async function resolveVidsrc(embedUrl, referer) {
  const clean = fixUrl(embedUrl);
  if (!clean) return null;

  const html1 = await getPage(clean, referer);
  if (!html1) return null;

  const $1 = cheerio.load(html1);
  let playerUrl = null;

  $1("iframe[src]").each((_, el) => {
    if (playerUrl) return;
    const s = $1(el).attr("src");
    if (s && s.trim()) {
      playerUrl = s.startsWith("http") ? s : fixUrl(s, clean);
    }
  });

  if (!playerUrl || !playerUrl.startsWith("http")) return null;

  const text = await getPage(playerUrl, clean);
  if (!text) return null;

  const m1 = text.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  const m2 = text.match(/file["']?\s*["']?["']?([^"']+\.m3u8[^"']*)["']/);
  const m3 = text.match(/https:[^"' ]+\.m3u8[^"' ]*/);
  const m3u8 = (m1 && m1[1]) || (m2 && m2[1]) || (m3 && m3[0]);
  if (!m3u8) return null;

  return {
    name: "Prmovies",
    title: "Prmovies • Vidsrc",
    url: m3u8,
    quality: "Unknown",
    headers: {
      "User-Agent": USER_AGENT,
      Referer: playerUrl,
    },
  };
}

// Movie / normal page player resolver
async function resolvePagePlayer($) {
  const streams = [];
  const tabLabels = {};

  $(".player_nav .idTabs li").each((_, el) => {
    const li = $(el);
    const anchor = li.find('a[href^="#"]').first();
    if (!anchor.length) return;
    const tabId = (anchor.attr("href") || "").replace(/^#/, "");
    const label = li.find(".les-content").first().text().trim();
    if (tabId && label) tabLabels[tabId] = label;
  });

  const iframeNodes = $(
    "#player2 iframe[src], #content-embed iframe[src], div.movieplay iframe[src]"
  ).toArray();

  for (const el of iframeNodes) {
    const iframe = $(el);
    const src = iframe.attr("src") || "";
    if (/speedostream/i.test(src) && src.includes("embed-")) {
      let tabId = null;
      iframe.parents().each((_, p) => {
        const id = $(p).attr("id");
        if (!tabId && id && id.startsWith("tab")) tabId = id;
      });
      const label = (tabId && tabLabels[tabId]) || "Prmovies";
      const stream = await resolveSpeedostream(src, label);
      if (stream) streams.push(stream);
    }
  }

  if (streams.length === 0) {
    const dlLinks = $('#list-downloads a[href*="speedostream"]').toArray();
    for (const el of dlLinks) {
      const a = $(el);
      const href = a.attr("href") || "";
      if (!href || href.includes("embed-")) continue;
      const label = a.find(".serv_tit").first().text().trim() || "Prmovies";
      const stream = await resolveSpeedostream(href, `${label} • Download`);
      if (stream) streams.push(stream);
    }
  }

  return streams;
}

// Episode page resolver
async function resolveEpisodePage($, pageUrl) {
  const streams = [];
  const iframeNodes = $("#player2 iframe[src], div.movieplay iframe[src]").toArray();

  for (const el of iframeNodes) {
    const src = $(el).attr("src") || "";
    if (/vidsrc/i.test(src)) {
      const stream = await resolveVidsrc(src, pageUrl);
      if (stream) streams.push(stream);
    } else if (/speedostream/i.test(src) && src.includes("embed-")) {
      const stream = await resolveSpeedostream(src, "Prmovies");
      if (stream) streams.push(stream);
    }
  }

  return streams;
}

// Main Nuvio Entry Point
async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    const meta = await getTmdbInfo(tmdbId, mediaType);
    if (!meta || !meta.title) return [];

    const results = await searchPrmovies(meta.title);
    if (!results.length) return [];

    const match = pickBestMatch(results, meta.title, meta.year, mediaType);
    if (!match) return [];

    let targetUrl = match.url;
    if (mediaType === "tv" && season && episode) {
      targetUrl = await resolveEpisodeUrl(match.url, season, episode);
      if (!targetUrl) return [];
    }

    const cleanUrl = targetUrl.split("#")[0].split("?")[0];
    const html = await getPage(cleanUrl);
    if (!html) return [];

    const $ = cheerio.load(html);
    if (/\/episode\//i.test(cleanUrl)) {
      return await resolveEpisodePage($, cleanUrl);
    }
    return await resolvePagePlayer($);
  } catch (e) {
    console.error("[Prmovies] Error:", e.message);
    return [];
  }
}

module.exports = { getStreams };
