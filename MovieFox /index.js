module.exports = require("../index.js");
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const cheerio = require("cheerio");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { extractFromUrl } = require("./extractors");

const app = express();
app.use(cors());

const BASE_MANIFEST = JSON.parse(
  fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8")
);

const UA =
  "Mozilla/5.0 (Linux; Android 15; Infinix X6851) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";
const P4U_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";

const TMDB_API_KEY = "b030404650f279792a8d3287232358e3";
const TMDB_BASE = "https://api.themoviedb.org/3";
const MULTI_DECRYPT_API = "https://enc-dec.app/api";
const VIDEASY_API = "https://api.speedracelight.com";
const HEXA_API = "https://theemoviedb.hexa.su";
const VIDZEE_API = "https://player.vidzee.wtf";
const WYZIE_SUBS_API = "https://sub.wyzie.io";

const SFLIX_COOKIES =
  "sflix_i18n_lang=en; _ga=GA1.1.622965780.1794742147; " +
  "sflix_token=%22eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjE5NjY4NTU1NTcyNzgwNjIyNzYsImF0cCI6MywiZXh0IjoiMTc5NDc0MjE0NyIsImV4cCI6MTgwMjUxODE0NywiaWF0IjoxNzk0NzQxODQ3fQ.8aOIckQOSKyISQdl85SAJvuMlhXfWodHmcPOIvlg0pM%22";

const UPSTREAM_MANIFESTS = {
  mf_1: {
    name: "MovieFox 1",
    base: "https://cncverse.dpdns.org/u/p_ij06hqyj40r4",
  },
  mf_2: {
    name: "MovieFox 2",
    base: "https://pengu.uk/%7B%22auth_token%22%3A%22LIuypj1fVzaEnmUrpUmn7_RyN-Vad4fzSP3p5NRukRs%22%7D",
  },
  mf_3: {
    name: "MovieFox 3",
    base: "https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAsNDgwcCIsInNvcnQiOiJkZXNjIiwiY29udGVudCI6ImxhdGluLGdlcm1hbixwb3J0dWd1ZXNlLGZyZW5jaCxpdGFsaWFuLGFzaWFuIiwiY2F0YWxvZ3MiOiJmZWF0dXJlZCxwb3B1bGFyIn0",
  },
  mf_4: {
    name: "MovieFox 4",
    base: "https://free.flixnest.app/eNqNUctuwjAQ_BefQXKcQKX8SoVWJt40W9Z25EciqPrvNa9CgUNPlnd2RrMzXwIwRnSJNAPThIBT-UXQzH4GwzEF1DaCwzT7sBNtChkXAvqACLEb0GrRCiXVWq6VWp7Zy544YViOPh6fqRYLcZPqdMIPHwijaN83f5BBO4cMZ_oTTK7jbBC0yZxE22uOxQo6vWWEZjeYIW-vBi9To4n31ify7hG5yj7MX8bxn527sAwF7NID6WSvyb_TFxoQRx_S5W5yMZUWgEwJuCeQrN7qdaMkKSWd_FxV9dzEapa-3le1rGqWq5LznVoii9D7YHU6dtQMz_DBOyzYGPxEBgOw7zSXtTGgpWzP3tIEts4QfQ7dqbRbJ2Lz_QPhgdTs",
  },
};

const ALL_SERVER_KEYS = [
  "mf_1", "mf_2", "mf_3", "mf_4",
  "play4u", "sflix", "prmovies",
  "vegamovies", "bollyflix", "themoviesflix",
  "dramaverse", "katdrama", "hindidrama", "animeworld",
  "vidzee", "videasy", "hexa",
];

const DEFAULT_CONFIG = {
  servers: ALL_SERVER_KEYS,
  lang: "ALL",
  qualities: ["4K", "1080p", "720p", "480p"],
  downloadOnly: false,
};

const TITLE_STOP_WORDS = new Set([
  "the", "a", "an", "of", "in", "on", "at", "to", "for", "and", "or", "is", "are", "with", "by",
]);

const http = axios.create({
  timeout: 6500,
  headers: {
    "User-Agent": UA,
    Accept: "text/html,application/json,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  },
  validateStatus: (s) => s >= 200 && s < 400,
});

async function safeGet(url, headers = {}, timeout = 6000) {
  try {
    const res = await http.get(url, { headers, timeout });
    return res.data;
  } catch {
    return null;
  }
}

async function safePost(url, data, headers = {}, timeout = 6000) {
  try {
    const res = await http.post(url, data, { headers, timeout });
    return res.data;
  } catch {
    return null;
  }
}

function parseConfig(rawConfig) {
  if (!rawConfig) return { ...DEFAULT_CONFIG };
  try {
    const obj = JSON.parse(Buffer.from(rawConfig, "base64url").toString("utf8"));
    return {
      servers: Array.isArray(obj.servers) && obj.servers.length ? obj.servers : DEFAULT_CONFIG.servers,
      lang: typeof obj.lang === "string" ? obj.lang.toUpperCase() : "ALL",
      qualities: Array.isArray(obj.qualities) && obj.qualities.length ? obj.qualities : DEFAULT_CONFIG.qualities,
      downloadOnly: Boolean(obj.downloadOnly),
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function cleanSearchTitle(raw = "") {
  return raw
    .replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ")
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/\b(?:hindi\s*dubbed|dual\s*audio|multi\s*audio|full\s*movie|watch\s*online|web-?dl|bluray|hdrip)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitleKey(raw = "") {
  return String(raw)
    .toLowerCase()
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/\b(?:season|part|chapter|vol|volume|s|ep|episode)\s*\d+\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function titleMatches(candidate, target) {
  const cNorm = normalizeTitleKey(candidate);
  const tNorm = normalizeTitleKey(target);
  if (!tNorm) return true;
  if (!cNorm) return false;
  if (cNorm === tNorm || cNorm.includes(tNorm) || tNorm.includes(cNorm)) return true;
  const tWords = tNorm.split(" ").filter((w) => w.length >= 2 && !TITLE_STOP_WORDS.has(w));
  const cSet = new Set(cNorm.split(" ").filter((w) => w.length >= 2 && !TITLE_STOP_WORDS.has(w)));
  if (!tWords.length) return true;
  return tWords.filter((w) => cSet.has(w)).length >= Math.min(2, tWords.length);
}

function normalizeUrl(rawUrl, baseHost) {
  const trimmed = String(rawUrl || "").replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `${baseHost.replace(/\/+$/, "")}/${trimmed.replace(/^\/+/, "")}`;
}

function isJunkUrl(url = "") {
  const low = url.toLowerCase();
  return [
    "backhoemoya", "/cx/", "exoclick", "popads", "propeller", "ardance.org",
    "fifa2026", "adsboosters", "googlevideo.com", "youtube.com", "youtu.be",
    "github.com", ".svg", ".ico", ".woff",
  ].some((j) => low.includes(j));
}

function matchesLangFilter(text, langFilter) {
  if (!langFilter || langFilter === "ALL") return true;
  const low = String(text || "").toLowerCase();
  if (low.includes("multi") || low.includes("dual") || low.includes("all audio")) return true;
  const hasHi = /\b(hindi|hin|hi|bollywood|hindidubbed)\b/.test(low);
  const hasEn = /\b(english|eng|en|hollywood)\b/.test(low);
  const hasSouth = /\b(tamil|telugu|malayalam|kannada|south|tam|tel|mal|kan)\b/.test(low);
  const hasAsian = /\b(korean|japanese|chinese|anime|kdrama|cdrama|kor|jpn|chi|zh|ja|ko)\b/.test(low);
  if (!hasHi && !hasEn && !hasSouth && !hasAsian) return true;
  if (langFilter === "HI") return hasHi;
  if (langFilter === "EN") return hasEn;
  if (langFilter === "SOUTH") return hasSouth;
  if (langFilter === "ASIAN") return hasAsian;
  return true;
}

function matchesQualityFilter(label, allowedQualities) {
  if (!allowedQualities || allowedQualities.length === 4) return true;
  const low = String(label || "").toLowerCase();
  if (!/\b(2160|1440|1080|720|480|360|4k|uhd|fhd|hd)\b/.test(low)) return true;
  if (/(2160|1440|4k|uhd)/.test(low)) return allowedQualities.includes("4K");
  if (/(1080|fhd)/.test(low)) return allowedQualities.includes("1080p");
  if (/720/.test(low)) return allowedQualities.includes("720p");
  return allowedQualities.includes("480p");
}

function makeStream({ source, label, url, headers = {}, subtitles = [] }) {
  const stream = { name: `MovieFox\n${source}`, title: label || source, url };
  if (Object.keys(headers).length > 0) {
    stream.behaviorHints = { notWebReady: true, proxyHeaders: { request: headers } };
  }
  if (subtitles.length > 0) stream.subtitles = subtitles;
  return stream;
}

async function resolveWithExtractors(providerName, urls, referer) {
  const res = await Promise.allSettled(
    [...new Set(urls)].slice(0, 4).map((u) => extractFromUrl(u, referer))
  );
  const out = [];
  for (const r of res) {
    if (r.status !== "fulfilled") continue;
    for (const item of r.value) {
      out.push(
        makeStream({
          source: `${providerName} · ${item.source}`,
          label: item.label,
          url: item.url,
          headers: item.headers,
          subtitles: item.subtitles,
        })
      );
    }
  }
  return out;
}

// =========================================================================
// METADATA: IMDb -> TMDB
// =========================================================================
async function resolveMeta(imdbId, isTv) {
  const data = await safeGet(
    `${TMDB_BASE}/find/${imdbId}?api_key=${TMDB_API_KEY}&external_source=imdb_id`,
    {},
    4500
  );
  if (!data) return { imdbId, tmdbId: null, title: "", searchTitle: "", year: "" };
  const item = isTv
    ? data.tv_results?.[0] || data.movie_results?.[0]
    : data.movie_results?.[0] || data.tv_results?.[0];
  if (!item) return { imdbId, tmdbId: null, title: "", searchTitle: "", year: "" };
  const title = item.title || item.name || item.original_title || item.original_name || "";
  const date = item.release_date || item.first_air_date || "";
  return {
    imdbId,
    tmdbId: item.id ? String(item.id) : null,
    title,
    searchTitle: cleanSearchTitle(title),
    year: date ? date.slice(0, 4) : "",
  };
}

// =========================================================================
// 1. UPSTREAM MANIFESTS (mf_1 - mf_4)
// =========================================================================
async function fetchUpstreamManifest(key, ctx) {
  const cfg = UPSTREAM_MANIFESTS[key];
  if (!cfg || !ctx.imdbId) return [];
  const epPath = ctx.isTv
    ? `/stream/series/${ctx.imdbId}:${ctx.season}:${ctx.episode}.json`
    : `/stream/movie/${ctx.imdbId}.json`;
  const data = await safeGet(`${cfg.base}${epPath}`, {}, 5500);
  if (!data || !Array.isArray(data.streams)) return [];
  return data.streams
    .filter((s) => s?.url?.startsWith("http") && !isJunkUrl(s.url))
    .map((s) =>
      makeStream({
        source: cfg.name,
        label: s.description || s.title || s.name || "Stream",
        url: s.url,
        headers: s.behaviorHints?.proxyHeaders?.request || s.behaviorHints?.headers || {},
        subtitles: Array.isArray(s.subtitles) ? s.subtitles : [],
      })
    );
}

// =========================================================================
// 2. PLAY4U
// =========================================================================
function p4uUnseal(value, key = "pa4u-stream-seal-v1") {
  if (!value || !value.startsWith("pa!~")) return value || "";
  let b64 = value.slice(4).replace(/-/g, "+").replace(/_/g, "/");
  if (b64.length % 4 === 2) b64 += "==";
  else if (b64.length % 4 === 3) b64 += "=";
  try {
    const raw = Buffer.from(b64, "base64");
    const kb = Buffer.from(key, "utf8");
    const out = Buffer.alloc(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ kb[i % kb.length];
    return out.toString("utf8").trim();
  } catch {
    return "";
  }
}

function p4uExtractVar(html, varName) {
  const markers = [`window.${varName} = `, `window.${varName}=`, `${varName} = `, `${varName}=`];
  let at = -1;
  for (const m of markers) {
    const idx = html.indexOf(m);
    if (idx >= 0) { at = idx; break; }
  }
  if (at < 0) return null;
  let start = html.indexOf("=", at) + 1;
  while (start < html.length && /\s/.test(html[start])) start++;
  if (html[start] !== "{") return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (esc) { esc = false; continue; }
    if (c === "\\") { esc = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (!inStr) {
      if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) return html.slice(start, i + 1);
      }
    }
  }
  return null;
}

async function fetchPlay4u(ctx) {
  if (!ctx.searchTitle) return [];
  const base = "https://play4u.org";
  const hdrs = { "User-Agent": P4U_UA, Referer: `${base}/` };
  const search = await safeGet(`${base}/api/search.php?q=${encodeURIComponent(ctx.searchTitle)}&page=1&per_page=15`, hdrs);
  if (!search || !Array.isArray(search.items)) return [];

  const matched =
    search.items.find((i) => i.imdb_id === ctx.imdbId && i.watch) ||
    search.items.find((i) => i.watch && titleMatches(i.title, ctx.title));
  if (!matched) return [];

  const html = await safeGet(normalizeUrl(matched.watch, base), hdrs);
  if (typeof html !== "string") return [];

  const sealKey = html.match(/window\.__PA_SEAL_KEY__\s*=\s*"([^"]*)"/)?.[1] || "pa4u-stream-seal-v1";
  const streamHdrs = { Referer: `${base}/`, Origin: base, "User-Agent": P4U_UA };
  const out = [];

  if (ctx.isTv && !matched.watch.includes("/watch/")) {
    const rawSeries = p4uExtractVar(html, "__PA_SERIES__");
    if (rawSeries) {
      try {
        const series = JSON.parse(rawSeries);
        const seasons = Object.values(series.seasons || {});
        const targetS = seasons.find((s) => Number(s.number) === ctx.season) || seasons[0];
        const eps = Object.values(targetS?.episodes || {});
        const epInfo = eps.find((e) => Number(e.number) === ctx.episode) || eps[0];
        const hls = normalizeUrl(p4uUnseal(epInfo?.hls, sealKey), base);
        if (hls.startsWith("http")) {
          const langs = (epInfo?.languages || []).map((l) => l.name).filter(Boolean).join("/");
          out.push(makeStream({ source: "Play4u", label: `Play4u HLS ${langs ? `· ${langs}` : ""}`, url: hls, headers: streamHdrs }));
          return out;
        }
      } catch {}
    }
  }

  const rawPlay = p4uExtractVar(html, "__PA_PLAY__") || p4uExtractVar(html, "__PA_DATA__");
  if (rawPlay) {
    try {
      const play = JSON.parse(rawPlay);
      for (const st of play.streams || []) {
        const unsealed = p4uUnseal(st.m3u8_url, sealKey);
        const link = unsealed
          ? normalizeUrl(unsealed, base)
          : st.domain_name && st.m3u8_path
          ? `https://${st.domain_name}${st.m3u8_path}`
          : "";
        if (link.startsWith("http")) {
          const langs = (st.languages || []).map((l) => l.name).filter(Boolean).join("/");
          const topQ = Math.max(0, ...(st.qualities || []).map((q) => q.height || parseInt(q.slug) || 0));
          out.push(makeStream({ source: "Play4u", label: `${st.label || "Play4u"} ${topQ ? `${topQ}p` : ""} ${langs ? `· ${langs}` : ""}`.trim(), url: link, headers: streamHdrs }));
        }
      }
    } catch {}
  }
  return out;
}

// =========================================================================
// 3. SFLIX
// =========================================================================
async function fetchSflix(ctx) {
  if (!ctx.searchTitle) return [];
  const host = "https://sflix.film";
  const playerUrl = "https://mzfi.me";
  const html = await safeGet(`${host}/search-result?keyword=${encodeURIComponent(ctx.searchTitle)}`, { Referer: `${host}/`, Cookie: SFLIX_COOKIES });
  if (typeof html !== "string") return [];

  const nuxtRaw = cheerio.load(html)("script#__NUXT_DATA__").html() || "";
  if (!nuxtRaw) return [];

  const matches = [];
  try {
    const arr = JSON.parse(nuxtRaw);
    for (const item of arr) {
      if (item && typeof item === "object" && "title" in item && "detailPath" in item) {
        const title = String(arr[item.title] || "").trim();
        const detailPath = String(arr[item.detailPath] || "").trim();
        const sid = item.subjectId >= 0 ? String(arr[item.subjectId] || "").trim() : "";
        if (title && detailPath && sid && titleMatches(title, ctx.title)) matches.push({ sid, detailPath });
      }
    }
  } catch {
    return [];
  }

  const out = [];
  const se = ctx.isTv ? ctx.season : 0;
  const ep = ctx.isTv ? ctx.episode : 0;

  for (const { sid, detailPath } of matches.slice(0, 2)) {
    const q = `subjectId=${sid}&se=${se}&ep=${ep}&detailPath=${detailPath}&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;
    const ref = `${playerUrl}/spa/videoPlayPage/movies/${detailPath}?id=${sid}&type=/movie/detail&lang=en`;
    const webHdrs = { Referer: ref, Origin: playerUrl, Accept: "application/json", Cookie: SFLIX_COOKIES, "x-client-info": '{"timezone":"Asia/Calcutta"}', "x-request-lang": "en", "x-vip-restrict": "0" };
    const play = await safeGet(`${host}/wefeed-h5api-bff/subject/play?${q}`, webHdrs);
    const data = play?.data;
    const buckets = [
      ...(data?.hls || []).map((x) => ({ ...x, kind: "HLS" })),
      ...(data?.dash || []).map((x) => ({ ...x, kind: "DASH" })),
      ...(data?.streams || []).map((x) => ({ ...x, kind: "MP4" })),
    ];
    for (const st of buckets) {
      if (st.vipLocked || !st.url) continue;
      const hdrs = { Origin: playerUrl, Referer: `${playerUrl}/`, "User-Agent": UA };
      if (st.signCookie) {
        hdrs[st.signHeaderKey || "X-MB-Token"] = st.signCookie;
        hdrs.Cookie = st.signCookie;
      }
      out.push(makeStream({ source: "Sflix", label: `Sflix ${st.kind} ${st.resolutions || st.resolution || "720"}p`, url: st.url, headers: hdrs }));
    }
    if (out.length) break;
  }
  return out;
}

// =========================================================================
// 4. PRMOVIES
// =========================================================================
async function fetchPrmovies(ctx) {
  if (!ctx.searchTitle) return [];
  const mirrors = ["https://prmovies.coupons", "https://prmovies.kids", "https://prmovies.beer"];
  const q = ctx.searchTitle.replace(/\s+/g, "+");

  let dom = null, searchHtml = null;
  for (const m of mirrors) {
    const html = await safeGet(`${m}/?s=${q}`, { Referer: `${m}/` }, 4500);
    if (typeof html === "string" && html.includes("ml-item")) { dom = m; searchHtml = html; break; }
  }
  if (!dom || !searchHtml) return [];

  const $s = cheerio.load(searchHtml);
  let matchedUrl = null;
  $s(".ml-item a.ml-mask[href]").each((_, el) => {
    if (matchedUrl) return;
    const t = $s(el).attr("oldtitle") || $s(el).attr("title") || $s(el).text();
    if (titleMatches(t, ctx.title)) matchedUrl = normalizeUrl($s(el).attr("href"), dom);
  });
  if (!matchedUrl) return [];

  let targetUrl = matchedUrl;
  let targetHtml = await safeGet(matchedUrl, { Referer: `${dom}/` });
  if (typeof targetHtml !== "string") return [];

  if (ctx.isTv && matchedUrl.includes("/series/")) {
    const $d = cheerio.load(targetHtml);
    let epHref = null;
    $d("#seasons .tvseason .les-content a[href]").each((_, el) => {
      const m = $d(el).text().match(/episode\s*[-:]?\s*(\d+)/i);
      if (m && Number(m[1]) === ctx.episode) epHref = normalizeUrl($d(el).attr("href"), dom);
    });
    if (epHref) {
      const epHtml = await safeGet(epHref, { Referer: matchedUrl });
      if (typeof epHtml === "string") { targetHtml = epHtml; targetUrl = epHref; }
    }
  }

  const $t = cheerio.load(targetHtml);
  const embeds = [];
  $t("#player2 iframe[src], #content-embed iframe[src], div.movieplay iframe[src]").each((_, el) => {
    const src = normalizeUrl($t(el).attr("src"), dom);
    if (src.startsWith("http")) embeds.push(src);
  });
  return resolveWithExtractors("Prmovies", embeds, targetUrl);
}

// =========================================================================
// 5. VEGAMOVIES
// =========================================================================
async function fetchVegaMovies(ctx) {
  if (!ctx.searchTitle && !ctx.imdbId) return [];
  const dom = "https://vegamovies11.in";
  const q = ctx.imdbId || ctx.searchTitle;
  const tsJson = await safeGet(`${dom}/search.php?q=${encodeURIComponent(q)}&page=1`, { Referer: `${dom}/` }, 5000);
  const hits = tsJson?.hits || [];
  let matchedUrl = null;
  for (const h of hits) {
    const d = h?.document;
    if (!d?.permalink) continue;
    if ((ctx.imdbId && d.imdb_id === ctx.imdbId) || titleMatches(String(d.post_title || "").replace(/Download /i, ""), ctx.title)) {
      matchedUrl = normalizeUrl(d.permalink, dom);
      break;
    }
  }
  if (!matchedUrl) return [];

  const detailHtml = await safeGet(matchedUrl, { Referer: `${dom}/` });
  if (typeof detailHtml !== "string") return [];
  const $ = cheerio.load(detailHtml);
  const targets = [];

  if (!ctx.isTv) {
    const btns = [];
    $("a:has(button.dwd-button)").each((_, el) => {
      const href = normalizeUrl($(el).attr("href"), dom);
      if (href.startsWith("http")) btns.push(href);
    });
    for (const link of btns.slice(0, 3)) {
      const interHtml = await safeGet(link, { Referer: matchedUrl });
      if (typeof interHtml !== "string") continue;
      const vHref = cheerio.load(interHtml)("a:contains('V-Cloud'), a[href*='vcloud'], a[href*='hubcloud']").first().attr("href");
      if (vHref?.startsWith("http")) targets.push(vHref);
    }
  } else {
    $("a[href*='vcloud'], a[href*='hubcloud']").each((_, el) => {
      const h = $(el).attr("href");
      if (h?.startsWith("http")) targets.push(h);
    });
  }
  return resolveWithExtractors("VegaMovies", targets, matchedUrl);
}

// =========================================================================
// 6. BOLLYFLIX
// =========================================================================
async function fetchBollyFlix(ctx) {
  if (!ctx.searchTitle && !ctx.imdbId) return [];
  const dom = "https://new1.bollyflix.tours";
  const q = ctx.imdbId || ctx.searchTitle;
  const html = await safeGet(`${dom}/search/${encodeURIComponent(q)}/page/1/`, { Referer: `${dom}/` }, 5000);
  if (typeof html !== "string") return [];

  const $s = cheerio.load(html);
  let matchedUrl = null;
  $s("div.post-cards > article, article").each((_, el) => {
    if (matchedUrl) return;
    const a = $s(el).find("a[href]").first();
    const href = a.attr("href") || "";
    const t = (a.attr("title") || $s(el).text()).replace(/Download /i, "").trim();
    if (href.startsWith("http") && (q === ctx.imdbId || titleMatches(t, ctx.title))) matchedUrl = href;
  });
  if (!matchedUrl) return [];

  const detailHtml = await safeGet(matchedUrl, { Referer: `${dom}/` });
  if (typeof detailHtml !== "string") return [];
  const $ = cheerio.load(detailHtml);
  const targets = [];

  const btns = [];
  $("a.dl, a.maxbutton-download-links, a.btnn").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    if (href.startsWith("http")) btns.push(href);
  });

  for (let link of btns.slice(0, 4)) {
    if (!link.includes("fastdlserver") && link.includes("?id=")) {
      const id = link.split("id=").pop().split("&")[0];
      const raw = await safeGet(`https://web.sidexfee.com/?id=${id}`, {}, 4000);
      const enc = typeof raw === "string" ? raw.match(/link":"([^"]+)/)?.[1]?.replace(/\\\//g, "/") : null;
      if (enc) {
        try {
          const dec = Buffer.from(enc, "base64").toString("utf8").trim();
          if (dec.startsWith("http")) link = dec;
        } catch {}
      }
    }
    if (link.startsWith("http")) targets.push(link);
  }
  return resolveWithExtractors("BollyFlix", targets, matchedUrl);
}

// =========================================================================
// 7. THEMOVIESFLIX
// =========================================================================
async function fetchTheMoviesFlix(ctx) {
  if (!ctx.searchTitle) return [];
  const dom = "https://themoviesflix.eat";
  const html = await safeGet(`${dom}/?s=${encodeURIComponent(ctx.searchTitle)}`, { Referer: `${dom}/` }, 5000);
  if (typeof html !== "string") return [];

  const $s = cheerio.load(html);
  let matchedUrl = null;
  $s("article.latestpost a[id=featured-thumbnail]").each((_, el) => {
    if (matchedUrl) return;
    const href = ($s(el).attr("href") || "").trim();
    const t = $s(el).attr("title") || $s(el).find("img").attr("alt") || "";
    if (href && titleMatches(t, ctx.title)) matchedUrl = normalizeUrl(href, dom);
  });
  if (!matchedUrl) return [];

  const detailHtml = await safeGet(matchedUrl, { Referer: `${dom}/` });
  if (typeof detailHtml !== "string") return [];
  const $ = cheerio.load(detailHtml);
  const targets = [];
  $("div.entry-content a[href]").each((_, el) => {
    const h = ($(el).attr("href") || "").trim();
    if (/(hubcloud|gdflix|fastdl|pixeldrain|gofile)/i.test(h) && h.startsWith("http")) targets.push(h);
  });
  return resolveWithExtractors("TheMoviesFlix", targets, matchedUrl);
}

// =========================================================================
// 8. DRAMAVERSE & KATDRAMA & HINDIDRAMA
// =========================================================================
async function fetchDramaVerse(ctx) {
  if (!ctx.searchTitle) return [];
  const base = "https://mydverse.com";
  const html = await safeGet(`${base}/?s=${encodeURIComponent(ctx.searchTitle)}`, { Referer: `${base}/` });
  if (typeof html !== "string") return [];

  const $s = cheerio.load(html);
  let matchedUrl = null;
  $s("li.post-item, article.item-list, a.post-thumb").each((_, el) => {
    if (matchedUrl) return;
    const a = el.tagName === "a" ? $s(el) : $s(el).find("h2.post-title a, h3.post-title a, a.post-thumb").first();
    const href = a.attr("href") || "";
    const t = a.text().trim() || a.attr("aria-label")?.split("|")[0]?.trim() || "";
    if (href && titleMatches(t, ctx.title)) matchedUrl = normalizeUrl(href, base);
  });
  if (!matchedUrl) return [];

  const detailHtml = await safeGet(matchedUrl, { Referer: `${base}/` });
  if (typeof detailHtml !== "string") return [];
  const $ = cheerio.load(detailHtml);
  const targets = [];
  const targetEp = ctx.isTv ? ctx.episode : 1;
  $("a.btn-slide, .entry-content a[href*='xcloud'], .entry-content a[href*='pixeldrain'], .entry-content a[href*='gdflix'], .entry-content a[href*='hubcloud']").each((_, el) => {
    const href = normalizeUrl($(el).attr("href"), matchedUrl);
    const label = $(el).text().trim();
    const ep = label.match(/(?:episode|ep|e)\s*0*(\d+)/i)?.[1];
    if (href.startsWith("http") && (!ctx.isTv || !ep || Number(ep) === targetEp)) targets.push(href);
  });
  return resolveWithExtractors("DramaVerse", targets, matchedUrl);
}

async function fetchKatDrama(ctx) {
  if (!ctx.searchTitle) return [];
  const base = "https://katdrama.org";
  const html = await safeGet(`${base}/?s=${encodeURIComponent(ctx.searchTitle)}`, { Referer: `${base}/` });
  if (typeof html !== "string") return [];

  const $s = cheerio.load(html);
  let matchedUrl = null;
  $s("article.latest-card h3.latest-title a, article.post h3 a, article.post h2 a").each((_, el) => {
    if (matchedUrl) return;
    if (titleMatches($s(el).text(), ctx.title)) matchedUrl = normalizeUrl($s(el).attr("href"), base);
  });
  if (!matchedUrl) return [];

  const detailHtml = await safeGet(matchedUrl, { Referer: `${base}/` });
  if (typeof detailHtml !== "string") return [];
  const $ = cheerio.load(detailHtml);
  const targets = [];
  $("a[href]").each((_, el) => {
    const h = normalizeUrl($(el).attr("href"), matchedUrl);
    if (/(hubcloud|gamerxyt|gdflix|pixeldrain|hbplay\.pages\.dev|fuckingfast|drive\.google)/i.test(h)) {
      targets.push(h);
    }
  });
  return resolveWithExtractors("KatDrama", targets, matchedUrl);
}

async function fetchHindiDrama(ctx) {
  if (!ctx.searchTitle) return [];
  const base = "https://hindidrama.net";
  const html = await safeGet(`${base}/search.php?q=${encodeURIComponent(ctx.searchTitle)}`, { Referer: `${base}/` });
  if (typeof html !== "string") return [];

  const $s = cheerio.load(html);
  let matchedUrl = null;
  $s(".grid .card a, .ac a.it").each((_, el) => {
    if (matchedUrl) return;
    const t = $s(el).find("h3, .t").text().trim() || $s(el).attr("title") || "";
    if (titleMatches(t, ctx.title)) matchedUrl = normalizeUrl($s(el).attr("href"), base);
  });
  if (!matchedUrl) return [];

  const detailHtml = await safeGet(matchedUrl, { Referer: `${base}/` });
  if (typeof detailHtml !== "string") return [];

  let watchUrl = matchedUrl;
  if (ctx.isTv) {
    const $d = cheerio.load(detailHtml);
    $d(".eplist ul li a, a[href*='/hindi-dubbed/watch-']").each((_, el) => {
      const m = $d(el).text().match(/(?:Episode|Ep|E)\s*(\d+)/i) || $d(el).attr("href")?.match(/-e(\d+)/i);
      if (m && Number(m[1]) === ctx.episode) watchUrl = normalizeUrl($d(el).attr("href"), base);
    });
  }

  const pageHtml = watchUrl === matchedUrl ? detailHtml : await safeGet(watchUrl, { Referer: matchedUrl });
  if (typeof pageHtml !== "string") return [];
  const $p = cheerio.load(pageHtml);
  const embeds = [];
  $p("iframe[src], [data-src], [data-url], [data-embed]").each((_, el) => {
    const raw = $p(el).attr("data-src") || $p(el).attr("src") || $p(el).attr("data-url") || $p(el).attr("data-embed") || "";
    const u = normalizeUrl(raw, base);
    if (u.startsWith("http") && !u.includes("hindidrama.net/hindi-dubbed")) embeds.push(u);
  });
  return resolveWithExtractors("HindiDrama", embeds, watchUrl);
}

// =========================================================================
// 9. ANIMEWORLD
// =========================================================================
async function fetchAnimeWorld(ctx) {
  if (!ctx.searchTitle) return [];
  const base = "https://watchanimeworld.top";
  const html = await safeGet(`${base}/page/1/?s=${encodeURIComponent(ctx.searchTitle)}`, { Referer: `${base}/` });
  if (typeof html !== "string") return [];

  const $s = cheerio.load(html);
  let matchedUrl = null;
  $s("li.post, article.post").each((_, el) => {
    if (matchedUrl) return;
    const link = $s(el).find("a[href*=/series/], a[href*=/movies/]").first().attr("href");
    const t = $s(el).find("h2, h3").first().text().trim();
    if (link && titleMatches(t, ctx.title)) matchedUrl = normalizeUrl(link, base);
  });
  if (!matchedUrl) return [];

  let watchUrl = matchedUrl;
  const detailHtml = await safeGet(matchedUrl, { Referer: `${base}/` });
  if (typeof detailHtml !== "string") return [];

  if (ctx.isTv && !matchedUrl.includes("/movies/")) {
    const $d = cheerio.load(detailHtml);
    $d("a[href*=/episode/]").each((_, el) => {
      const href = normalizeUrl($d(el).attr("href"), base);
      const m = href.match(/(\d+)x(\d+)/);
      if (m && Number(m[1]) === ctx.season && Number(m[2]) === ctx.episode) watchUrl = href;
    });
  }

  const pageHtml = watchUrl === matchedUrl ? detailHtml : await safeGet(watchUrl, { Referer: matchedUrl });
  if (typeof pageHtml !== "string") return [];
  const $p = cheerio.load(pageHtml);
  const out = [];
  const iframes = [];
  $p("iframe").each((_, el) => {
    const src = $p(el).attr("data-src") || $p(el).attr("src");
    if (src) iframes.push(normalizeUrl(src, base));
  });

  for (const iframe of iframes) {
    if (/zephyrix|zephyrflick/i.test(iframe)) {
      const vid = iframe.match(/\/video\/([a-f0-9]+)/)?.[1];
      const pBase = iframe.match(/(https?:\/\/[^/]+)/)?.[1];
      if (!vid || !pBase) continue;
      const body = new URLSearchParams({ hash: vid, r: `${base}/` }).toString();
      const res = await safePost(`${pBase}/player/index.php?data=${vid}&do=getVideo`, body, {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Requested-With": "XMLHttpRequest",
        Origin: pBase,
        Referer: `${pBase}/video/${vid}`,
      });
      const streamUrl = res?.videoSource || res?.securedLink;
      if (streamUrl?.startsWith("http")) {
        out.push(makeStream({ source: "AnimeWorld", label: "AnimeWorld Multi-Audio HLS", url: streamUrl, headers: { Referer: `${pBase}/`, "User-Agent": UA } }));
      }
    }
  }
  return out;
}

// =========================================================================
// 10. VIDZEE, VIDEASY, HEXA
// =========================================================================
async function fetchVidzee(ctx) {
  if (!ctx.tmdbId) return [];
  const rawKey = Buffer.from("QTdrUDl4TTJRdjhMcjROejFIdDZZYzNCdzVKZjBEc1U=", "base64").toString("utf8");
  const keyBuf = Buffer.alloc(32, 0);
  Buffer.from(rawKey, "utf8").copy(keyBuf);

  const results = await Promise.allSettled(
    [0, 1, 2, 4, 5, 6].map(async (sr) => {
      const api = ctx.isTv
        ? `${VIDZEE_API}/api/server?id=${ctx.tmdbId}&sr=${sr}&ss=${ctx.season}&ep=${ctx.episode}`
        : `${VIDZEE_API}/api/server?id=${ctx.tmdbId}&sr=${sr}`;
      const json = await safeGet(api, { Referer: `${VIDZEE_API}/` }, 4500);
      if (!json || !Array.isArray(json.url)) return [];
      const subs = (json.tracks || []).filter((t) => t.url?.startsWith("http")).map((t, i) => ({ id: `vz_${sr}_${i}`, url: t.url, lang: t.lang || "eng" }));
      const streams = [];
      for (const item of json.url) {
        if (!item.link) continue;
        try {
          const [ivB64, ctB64] = Buffer.from(item.link, "base64").toString("utf8").split(":");
          const d = crypto.createDecipheriv("aes-256-cbc", keyBuf, Buffer.from(ivB64, "base64"));
          const dec = d.update(ctB64, "base64", "utf8") + d.final("utf8");
          if (dec.startsWith("https://")) {
            streams.push(makeStream({ source: "VidZee", label: `${item.name || `Srv ${sr}`} (${item.lang || "Multi"})`, url: dec, headers: { Referer: `${VIDZEE_API}/`, "User-Agent": UA }, subtitles: subs }));
          }
        } catch {}
      }
      return streams;
    })
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

async function fetchVideasy(ctx) {
  if (!ctx.tmdbId || !ctx.searchTitle) return [];
  const hdrs = { Origin: "https://player.videasy.to", Referer: "https://player.videasy.to/", "User-Agent": UA };
  const seed = (await safeGet(`${VIDEASY_API}/seed?mediaId=${ctx.tmdbId}`, hdrs, 4000))?.seed;
  if (!seed) return [];

  const encTitle = encodeURIComponent(encodeURIComponent(ctx.searchTitle));
  const results = await Promise.allSettled(
    ["myflixerzupcloud", "m4uhd", "hdmovie", "cdn"].map(async (srv) => {
      const api = ctx.isTv
        ? `${VIDEASY_API}/${srv}/sources-with-title?title=${encTitle}&mediaType=tv&tmdbId=${ctx.tmdbId}&episodeId=${ctx.episode}&seasonId=${ctx.season}&imdbId=${ctx.imdbId}&enc=2&seed=${seed}`
        : `${VIDEASY_API}/${srv}/sources-with-title?title=${encTitle}&mediaType=movie&tmdbId=${ctx.tmdbId}&imdbId=${ctx.imdbId}&enc=2&seed=${seed}`;
      const encData = await safeGet(api, hdrs, 4000);
      if (typeof encData !== "string" || !encData) return [];
      const dec = await safePost(`${MULTI_DECRYPT_API}/dec-videasy`, { text: encData, id: Number(ctx.tmdbId), seed });
      return (dec?.result?.sources || [])
        .filter((s) => s.url?.startsWith("http"))
        .map((s) => makeStream({ source: "Videasy", label: `${srv.toUpperCase()} ${s.quality || "1080p"}`, url: s.url, headers: hdrs }));
    })
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

async function fetchHexa(ctx) {
  if (!ctx.tmdbId) return [];
  const token = (await safeGet(`${MULTI_DECRYPT_API}/enc-hexa`, {}, 4000))?.result?.token;
  if (!token) return [];
  const keyHex = crypto.randomBytes(32).toString("hex");
  const mediaPath = ctx.isTv ? `tv/${ctx.tmdbId}/season/${ctx.season}/episode/${ctx.episode}` : `movie/${ctx.tmdbId}`;
  const encData = await safeGet(
    `${HEXA_API}/api/tmdb/${mediaPath}/images`,
    { Accept: "text/plain", "X-Api-Key": keyHex, "X-Fingerprint-Lite": "e9136c41504646444", Referer: "https://hexa.su/", "X-Cap-Token": token },
    4500
  );
  if (typeof encData !== "string" || !encData) return [];
  const dec = await safePost(`${MULTI_DECRYPT_API}/dec-hexa`, { text: encData, key: keyHex });
  return (dec?.result?.sources || [])
    .filter((s) => s.url?.startsWith("http"))
    .map((s) => makeStream({ source: "Hexa", label: `Hexa ${s.server || "HLS"} 1080p`, url: s.url, headers: { Referer: "https://hexa.su/", "User-Agent": UA } }));
}

// =========================================================================
// SUBTITLES: Wyzie
// =========================================================================
async function fetchWyzieSubs(ctx) {
  if (!ctx.imdbId) return [];
  const url = ctx.isTv
    ? `${WYZIE_SUBS_API}/search?id=${ctx.imdbId}&season=${ctx.season}&episode=${ctx.episode}&source=all`
    : `${WYZIE_SUBS_API}/search?id=${ctx.imdbId}&source=all`;
  const arr = await safeGet(url, {}, 3500);
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 15).map((s, idx) => ({ id: `wyzie_${idx}`, url: s.url, lang: s.display || s.language || "eng" }));
}

// =========================================================================
// ROUTES
// =========================================================================
app.get("/manifest.json", (req, res) => res.json(BASE_MANIFEST));
app.get("/:config/manifest.json", (req, res) => {
  const cfg = parseConfig(req.params.config);
  res.json({ ...BASE_MANIFEST, name: `MovieFox Ultra (${cfg.lang})` });
});

async function handleStream(req, res, cfg) {
  const { type, id } = req.params;
  const parts = id.replace(/\.json$/, "").split(":");
  const imdbId = parts[0];
  const isTv = type === "series" || parts.length >= 3;
  const season = Number(parts[1] || 1);
  const episode = Number(parts[2] || 1);

  const meta = await resolveMeta(imdbId, isTv);
  const ctx = { ...meta, isTv, season, episode };

  const fetcherMap = {
    mf_1: () => fetchUpstreamManifest("mf_1", ctx),
    mf_2: () => fetchUpstreamManifest("mf_2", ctx),
    mf_3: () => fetchUpstreamManifest("mf_3", ctx),
    mf_4: () => fetchUpstreamManifest("mf_4", ctx),
    play4u: () => fetchPlay4u(ctx),
    sflix: () => fetchSflix(ctx),
    prmovies: () => fetchPrmovies(ctx),
    vegamovies: () => fetchVegaMovies(ctx),
    bollyflix: () => fetchBollyFlix(ctx),
    themoviesflix: () => fetchTheMoviesFlix(ctx),
    dramaverse: () => fetchDramaVerse(ctx),
    katdrama: () => fetchKatDrama(ctx),
    hindidrama: () => fetchHindiDrama(ctx),
    animeworld: () => fetchAnimeWorld(ctx),
    vidzee: () => fetchVidzee(ctx),
    videasy: () => fetchVideasy(ctx),
    hexa: () => fetchHexa(ctx),
  };

  const enabled = cfg.servers.filter((k) => fetcherMap[k]);
  const [subRes, ...serverRes] = await Promise.allSettled([
    fetchWyzieSubs(ctx),
    ...enabled.map((k) => fetcherMap[k]()),
  ]);

  const sharedSubs = subRes.status === "fulfilled" ? subRes.value : [];
  const seen = new Set();
  const streams = [];

  for (const r of serverRes) {
    if (r.status !== "fulfilled" || !Array.isArray(r.value)) continue;
    for (const st of r.value) {
      if (!st.url || isJunkUrl(st.url) || seen.has(st.url)) continue;
      const isHls = st.url.includes(".m3u8") || st.url.includes(".mpd");
      if (cfg.downloadOnly && isHls) continue;
      if (!matchesLangFilter(`${st.name} ${st.title}`, cfg.lang)) continue;
      if (!isHls && !matchesQualityFilter(st.title, cfg.qualities)) continue;

      seen.add(st.url);
      if ((!st.subtitles || !st.subtitles.length) && sharedSubs.length) st.subtitles = sharedSubs;
      streams.push(st);
    }
  }

  res.setHeader("Cache-Control", "max-age=1800, public");
  res.json({ streams });
}

app.get("/stream/:type/:id.json", (req, res) => handleStream(req, res, DEFAULT_CONFIG));
app.get("/:config/stream/:type/:id.json", (req, res) => handleStream(req, res, parseConfig(req.params.config)));

app.get(["/", "/configure", "/:config/configure"], (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>MovieFox Ultra — Nuvio Config</title>
<style>
  body { background:#090D18; color:#fff; font-family:system-ui,sans-serif; max-width:580px; margin:24px auto; padding:16px; }
  .card { background:#111829; border:1px solid #26334D; border-radius:16px; padding:18px; margin-bottom:14px; }
  h1 { margin:0 0 4px; font-size:20px; color:#38BDF8; }
  .sub { color:#94A3B8; font-size:12px; margin-bottom:16px; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  label { display:flex; align-items:center; gap:8px; background:#0B1120; padding:8px 10px; border-radius:10px; font-size:13px; cursor:pointer; }
  select { width:100%; padding:10px; border-radius:10px; background:#0B1120; color:#fff; border:1px solid #26334D; }
  button { width:100%; padding:12px; border:none; border-radius:12px; background:linear-gradient(90deg,#7C3AED,#2563EB); color:#fff; font-weight:700; font-size:14px; cursor:pointer; margin-top:8px; }
  input[type=text] { width:100%; box-sizing:border-box; padding:10px; border-radius:10px; background:#060911; color:#6EE7B7; border:1px solid #26334D; margin-top:10px; font-size:12px; }
</style>
</head>
<body>
  <div class="card">
    <h1>⚡ MOVIEFOX ULTRA MAX</h1>
    <div class="sub">Configure your Nuvio / Stremio Addon</div>
    <p style="font-size:12px;color:#94A3B8;margin:0 0 8px;">LANGUAGE FILTER</p>
    <select id="lang">
      <option value="ALL">🌐 All Languages</option>
      <option value="HI">🇮🇳 Hindi Only</option>
      <option value="EN">🇺🇸 English</option>
      <option value="SOUTH">🎬 South Indian</option>
      <option value="ASIAN">🌏 Asian / Anime</option>
    </select>
  </div>
  <div class="card">
    <p style="font-size:12px;color:#94A3B8;margin:0 0 8px;">SERVERS</p>
    <div class="grid" id="srvGrid"></div>
  </div>
  <div class="card">
    <p style="font-size:12px;color:#94A3B8;margin:0 0 8px;">QUALITIES</p>
    <div class="grid">
      <label><input type="checkbox" class="qual" value="4K" checked> 4K / 1440p</label>
      <label><input type="checkbox" class="qual" value="1080p" checked> 1080p FHD</label>
      <label><input type="checkbox" class="qual" value="720p" checked> 720p HD</label>
      <label><input type="checkbox" class="qual" value="480p" checked> 480p SD</label>
    </div>
    <button onclick="gen()">GENERATE & COPY NUVIO MANIFEST URL</button>
    <input type="text" id="out" readonly placeholder="Manifest URL will appear here..." />
  </div>
<script>
  const servers = ${JSON.stringify(ALL_SERVER_KEYS)};
  const grid = document.getElementById('srvGrid');
  servers.forEach(s => {
    grid.innerHTML += '<label><input type="checkbox" class="srv" value="'+s+'" checked> '+s.toUpperCase()+'</label>';
  });
  function gen() {
    const cfg = {
      lang: document.getElementById('lang').value,
      servers: [...document.querySelectorAll('.srv:checked')].map(e => e.value),
      qualities: [...document.querySelectorAll('.qual:checked')].map(e => e.value)
    };
    const b64 = btoa(JSON.stringify(cfg)).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
    const url = location.origin + '/' + b64 + '/manifest.json';
    const out = document.getElementById('out');
    out.value = url;
    navigator.clipboard?.writeText(url);
  }
</script>
</body>
</html>`);
});

if (require.main === module) {
  const PORT = process.env.PORT || 7000;
  app.listen(PORT, () => console.log("MovieFox Nuvio Addon running on :" + PORT));
}

module.exports = app;

