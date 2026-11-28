const express = require("express");
const cheerio = require("cheerio");

const app = express();
const PORT = process.env.PORT || 7000;

const MANIFEST = {
  id: "com.hungrysturdy.prmovies",
  version: "1.0.0",
  name: "Prmovies",
  description: "Watch movies and series from Prmovies (Speedostream & Vidsrc)",
  resources: ["stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: [],
};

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

// Stremio ke liye CORS zaroori hai
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  next();
});

// Helper functions
function getHost(url, fallback = "speedostream1.com") {
  try {
    return new URL(url).host || fallback;
  } catch {
    return fallback;
  }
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

async function fetchSingleUrl(targetUrl, referer = null) {
  try {
    const headers = { ...BROWSER_HEADERS };
    if (referer) headers.Referer = referer;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(targetUrl, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status >= 200 && res.status < 300) {
      return await res.text();
    }
    return null;
  } catch {
    return null;
  }
}

async function getPage(url, referer = null) {
  const lower = url.toLowerCase();
  const matchedDomain = MIRROR_DOMAINS.find((d) =>
    lower.startsWith(d.toLowerCase())
  );

  if (!matchedDomain) {
    return await fetchSingleUrl(url, referer);
  }

  const candidates = [...new Set([mainUrl.replace(/\/+$/, ""), ...MIRROR_DOMAINS])];
  const pathSuffix = url.slice(matchedDomain.length);

  for (const domain of candidates) {
    const html = await fetchSingleUrl(domain + pathSuffix, referer);
    if (html) {
      if (mainUrl !== domain) mainUrl = domain;
      return html;
    }
  }
  return null;
}

// Cinemeta se IMDb ID -> Title & Year (No API key needed)
async function getMetaFromCinemeta(type, imdbId) {
  try {
    const res = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${imdbId}.json`);
    if (!res.ok) return null;
    const data = await res.json();
    const meta = data?.meta;
    if (!meta?.name) return null;
    const yearMatch = String(meta.releaseInfo || meta.year || "").match(/\d{4}/);
    return {
      title: meta.name,
      year: yearMatch ? parseInt(yearMatch[0], 10) : null,
    };
  } catch {
    return null;
  }
}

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

function pickBestMatch(items, targetTitle, targetYear, type) {
  const wantSeries = type === "series";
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

  return matchedUrl || seriesUrl;
}

function buildStremioStream(label, m3u8Url, referer) {
  return {
    name: "Prmovies",
    title: (label || "Prmovies").slice(0, 40),
    url: m3u8Url,
    behaviorHints: {
      notWebReady: true,
      proxyHeaders: {
        request: {
          "User-Agent": USER_AGENT,
          Referer: referer,
        },
      },
    },
  };
}

async function resolveSpeedostream(embedUrl, label) {
  const clean = fixUrl(embedUrl);
  if (!clean) return null;

  const host = getHost(clean, "speedostream1.com");
  const referer = `https://${host}/`;
  const text = await getPage(clean, referer);
  if (!text || /embeds disabled/i.test(text)) return null;

  const m1 = text.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  const m2 = text.match(/sources\s*:\s*\[\s*\{?\s*file\s*:\s*["']([^"']+)["']/);
  const m3u8 = m1?.[1] || m2?.[1];
  if (!m3u8) return null;

  return buildStremioStream(label, m3u8, referer);
}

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
  const m3u8 = m1?.[1] || m2?.[1] || m3?.[0];
  if (!m3u8) return null;

  return buildStremioStream("Prmovies • Vidsrc", m3u8, playerUrl);
}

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

  const iframes = $(
    "#player2 iframe[src], #content-embed iframe[src], div.movieplay iframe[src]"
  ).toArray();

  for (const el of iframes) {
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

async function resolveEpisodePage($, pageUrl) {
  const streams = [];
  const iframes = $("#player2 iframe[src], div.movieplay iframe[src]").toArray();

  for (const el of iframes) {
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

// --- Stremio Routes ---

app.get("/", (req, res) => {
  res.send("Prmovies Stremio Addon is running. Use /manifest.json to install.");
});

app.get("/manifest.json", (req, res) => {
  res.json(MANIFEST);
});

// Debug route: Mirrors aur Cloudflare status check karne ke liye
app.get("/debug", async (req, res) => {
  const q = req.query.q || "jawan";
  const report = {};

  for (const domain of MIRROR_DOMAINS) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4000);
      const r = await fetch(`${domain}/?s=${encodeURIComponent(q)}`, {
        headers: BROWSER_HEADERS,
        signal: controller.signal,
      });
      clearTimeout(t);
      const text = await r.text();
      report[domain] = {
        status: r.status,
        isCloudflare: /cloudflare|just a moment|cf-browser-verification/i.test(text),
        itemsFound: (text.match(/ml-item/g) || []).length,
      };
    } catch (e) {
      report[domain] = { error: e.message };
    }
  }
  res.json(report);
});

app.get("/stream/:type/:id.json", async (req, res) => {
  try {
    const { type, id } = req.params;
    const [imdbId, season, episode] = id.split(":");

    const meta = await getMetaFromCinemeta(type, imdbId);
    if (!meta?.title) return res.json({ streams: [] });

    const results = await searchPrmovies(meta.title);
    if (!results.length) return res.json({ streams: [] });

    const match = pickBestMatch(results, meta.title, meta.year, type);
    if (!match) return res.json({ streams: [] });

    let targetUrl = match.url;
    if (type === "series" && season && episode) {
      targetUrl = await resolveEpisodeUrl(match.url, season, episode);
      if (!targetUrl) return res.json({ streams: [] });
    }

    const cleanUrl = targetUrl.split("#")[0].split("?")[0];
    const html = await getPage(cleanUrl);
    if (!html) return res.json({ streams: [] });

    const $ = cheerio.load(html);
    const streams = /\/episode\//i.test(cleanUrl)
      ? await resolveEpisodePage($, cleanUrl)
      : await resolvePagePlayer($);

    res.json({ streams });
  } catch (err) {
    console.error("[Prmovies Error]:", err.message);
    res.json({ streams: [] });
  }
});

// Local aur Render ke liye
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Prmovies Addon running at http://localhost:${PORT}/manifest.json`);
  });
}

// Vercel ke liye
module.exports = app;

