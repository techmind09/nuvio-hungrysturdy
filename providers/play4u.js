const axios = require("axios");
const cheerio = require("cheerio");

const FIREBASE_RTDB_URL = "https://cloudstreampluginhelper-default-rtdb.firebaseio.com/.json";
const SEAL_PREFIX = "pa!~";
const DEFAULT_SEAL_KEY = "pa4u-stream-seal-v1";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";

const PLAY4U_CATEGORIES = [
  { key: "latest", label: "Play4u Latest", type: "movie", filter: {} },
  { key: "movies", label: "Play4u Movies", type: "movie", filter: { type: "movie" } },
  { key: "series", label: "Play4u Series", type: "series", filter: { type: "series" } },
  { key: "bollywood", label: "Play4u Bollywood", type: "movie", filter: { industry: "bollywood" } },
  { key: "hollywood", label: "Play4u Hollywood", type: "movie", filter: { industry: "hollywood" } },
  { key: "kollywood", label: "Play4u Kollywood", type: "movie", filter: { industry: "kollywood" } },
  { key: "tollywood", label: "Play4u Tollywood", type: "movie", filter: { industry: "tollywood" } },
  { key: "mollywood", label: "Play4u Mollywood", type: "movie", filter: { industry: "mollywood" } },
  { key: "action", label: "Play4u Action", type: "movie", filter: { genre: "action" } },
  { key: "adventure", label: "Play4u Adventure", type: "movie", filter: { genre: "adventure" } },
  { key: "animation", label: "Play4u Animation", type: "movie", filter: { genre: "animation" } },
  { key: "comedy", label: "Play4u Comedy", type: "movie", filter: { genre: "comedy" } },
  { key: "crime", label: "Play4u Crime", type: "movie", filter: { genre: "crime" } },
  { key: "drama", label: "Play4u Drama", type: "movie", filter: { genre: "drama" } },
  { key: "family", label: "Play4u Family", type: "movie", filter: { genre: "family" } },
  { key: "fantasy", label: "Play4u Fantasy", type: "movie", filter: { genre: "fantasy" } },
  { key: "history", label: "Play4u History", type: "movie", filter: { genre: "history" } },
  { key: "horror", label: "Play4u Horror", type: "movie", filter: { genre: "horror" } },
  { key: "mystery", label: "Play4u Mystery", type: "movie", filter: { genre: "mystery" } },
  { key: "romance", label: "Play4u Romance", type: "movie", filter: { genre: "romance" } },
  { key: "scifi", label: "Play4u Sci-Fi", type: "series", filter: { genre: "science-fiction" } },
  { key: "thriller", label: "Play4u Thriller", type: "movie", filter: { genre: "thriller" } },
  { key: "war", label: "Play4u War", type: "movie", filter: { genre: "war" } }
];

let play4uBaseUrl = "https://play4u.org";

async function refreshPlay4uDomain() {
  try {
    const { data } = await axios.get(FIREBASE_RTDB_URL, { timeout: 4500 });
    const d = data?.play4u || data?.play4u_url || data?.play4u_domain;
    if (typeof d === "string" && d.includes("play4u")) {
      play4uBaseUrl = d.replace(/\/+$/, "");
    }
  } catch {}
  return play4uBaseUrl;
}

function unseal(value, key = DEFAULT_SEAL_KEY) {
  if (!value || typeof value !== "string") return "";
  if (!value.startsWith(SEAL_PREFIX)) return value;
  let b64 = value.slice(SEAL_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
  const rem = b64.length % 4;
  if (rem === 1) return "";
  if (rem === 2) b64 += "==";
  if (rem === 3) b64 += "=";
  try {
    const raw = Buffer.from(b64, "base64");
    const kb = Buffer.from(key, "utf8");
    const chars = [];
    for (let i = 0; i < raw.length; i++) {
      const code = raw[i] ^ kb[i % kb.length];
      if (code < 32 || code > 126) return "";
      chars.push(String.fromCharCode(code));
    }
    return chars.join("");
  } catch {
    return "";
  }
}

function getSealKey(html) {
  const m = String(html).match(/window\.__PA_SEAL_KEY__\s*=\s*"([^"]*)"/);
  return m?.[1] && m[1].trim() ? m[1].trim() : DEFAULT_SEAL_KEY;
}

function extractWindowObject(html, varName) {
  const marker = `window.${varName} = `;
  const at = html.indexOf(marker);
  if (at < 0) return null;
  let start = html.indexOf("=", at) + 1;
  while (start < html.length && /\s/.test(html[start])) start++;
  if (html[start] !== "{") return null;

  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === "\\") {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === "{" || ch === "[") depth++;
      else if (ch === "}" || ch === "]") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function usableLink(base, raw) {
  if (!raw || typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  if (s.startsWith("https://") || s.startsWith("http://")) return s;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("/")) return `${base}${s}`;
  return undefined;
}

function maxHeight(list) {
  if (!Array.isArray(list) || !list.length) return undefined;
  let best = 0;
  for (const q of list) {
    const h =
      typeof q?.height === "number"
        ? q.height
        : parseInt(String(q?.slug || "").replace(/p$/i, ""), 10);
    if (!Number.isNaN(h) && h > best) best = h;
  }
  return best > 0 ? best : undefined;
}

function formatAudio(langs) {
  if (!Array.isArray(langs) || !langs.length) return "";
  return langs.map((l) => l?.name).filter(Boolean).join("/");
}

async function querySearchApi(base, { q = "", page = 1, perPage = 24, type, genre, industry, lang } = {}) {
  const params = new URLSearchParams({
    q: String(q || ""),
    page: String(Math.max(1, Number(page) || 1)),
    per_page: String(perPage)
  });
  if (type) params.set("type", type);
  if (genre) params.set("genre", genre);
  if (industry) params.set("industry", industry);
  if (lang) params.set("lang", lang);

  const { data } = await axios.get(`${base}/api/search.php?${params.toString()}`, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${base}/`
    },
    timeout: 7500
  });
  return Array.isArray(data?.items) ? data.items : [];
}

function mapSearchItems(base, rawItems, defaultType = "movie") {
  return rawItems
    .map((it) => {
      const watchPath = it?.watch && String(it.watch).startsWith("/") ? it.watch : "";
      if (!watchPath) return null;
      const mType = String(it?.media_type || defaultType).toLowerCase().includes("series") ? "series" : "movie";
      const yearNum = it?.year ? parseInt(String(it.year).slice(0, 4), 10) || undefined : undefined;
      return {
        id: `p4u:${mType}:${encodeURIComponent(watchPath)}`,
        type: mType,
        name: it?.title || "Unknown",
        poster: usableLink(base, it?.poster_url),
        background: usableLink(base, it?.backdrop),
        description: it?.overview || undefined,
        year: yearNum,
        releaseInfo: yearNum ? String(yearNum) : undefined
      };
    })
    .filter(Boolean);
}

async function fetchPlay4uCatalog({ catKey, search, skip, type } = {}) {
  const base = await refreshPlay4uDomain();
  const page = Math.floor((Number(skip) || 0) / 24) + 1;

  if (search && search.trim()) {
    const items = await querySearchApi(base, { q: search.trim(), page, type });
    return mapSearchItems(base, items, type || "movie");
  }

  const cat = PLAY4U_CATEGORIES.find((c) => c.key === catKey) || PLAY4U_CATEGORIES[0];

  // Empty query ke saath "Latest" row me movie aur series merge karein
  if (cat.key === "latest" && !type) {
    const [movies, series] = await Promise.all([
      querySearchApi(base, { page, type: "movie" }),
      querySearchApi(base, { page, type: "series" })
    ]);
    const merged = [];
    const maxLen = Math.max(movies.length, series.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < movies.length) merged.push(movies[i]);
      if (i < series.length) merged.push(series[i]);
    }
    return mapSearchItems(base, merged, "movie");
  }

  const items = await querySearchApi(base, {
    page,
    type: type || cat.filter.type,
    genre: cat.filter.genre,
    industry: cat.filter.industry,
    lang: cat.filter.lang
  });
  return mapSearchItems(base, items, cat.type);
}

async function getPlay4uMeta(type, rawId) {
  const parts = String(rawId).split(":");
  const encodedPath = parts[2] || "";
  if (!encodedPath) return null;
  const watchPath = decodeURIComponent(encodedPath);
  const base = await refreshPlay4uDomain();
  const pageUrl = usableLink(base, watchPath);
  if (!pageUrl) return null;

  try {
    const { data: html } = await axios.get(pageUrl, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        Referer: `${base}/`
      },
      timeout: 8000
    });

    const sealKey = getSealKey(html);
    const seriesPayload = extractWindowObject(html, "__PA_SERIES__");
    const playPayload = extractWindowObject(html, "__PA_PLAY__");

    if (seriesPayload && seriesPayload.seasons && typeof seriesPayload.seasons === "object") {
      const videos = [];
      for (const [sKey, sVal] of Object.entries(seriesPayload.seasons)) {
        const sNum = Number(sVal?.number || sKey) || 1;
        const eps = sVal?.episodes && typeof sVal.episodes === "object" ? Object.entries(sVal.episodes) : [];
        for (const [eKey, eVal] of eps) {
          const epNum = Number(eVal?.number || eKey) || 1;
          const rawHls = unseal(eVal?.hls || "", sealKey);
          const streamUrl = usableLink(base, rawHls);
          if (!streamUrl) continue;

          const topH = maxHeight(eVal?.qualities);
          const refObj = {
            u: streamUrl,
            q: topH ? `${topH}p` : "HD",
            a: formatAudio(eVal?.languages)
          };
          const b64Ref = encodeURIComponent(Buffer.from(JSON.stringify(refObj)).toString("base64"));
          videos.push({
            id: `p4u:ep:${b64Ref}`,
            title: eVal?.title || `Episode ${epNum}`,
            season: sNum,
            episode: epNum,
            thumbnail: usableLink(base, eVal?.still || sVal?.poster || seriesPayload.poster)
          });
        }
      }
      return {
        id: rawId,
        type: "series",
        name: seriesPayload.title || "Series",
        poster: usableLink(base, seriesPayload.poster),
        background: usableLink(base, seriesPayload.backdrop || seriesPayload.poster),
        description: seriesPayload.overview || "",
        videos
      };
    }

    const $ = cheerio.load(html);
    const item = playPayload?.item;
    const title = item?.title || $("h1, h2").first().text().trim() || "Movie";
    const poster = usableLink(base, item?.poster_url || item?.cover_url || $("meta[property='og:image']").attr("content"));
    const streams = Array.isArray(playPayload?.streams) ? playPayload.streams : [];

    const resolvedList = streams
      .map((st) => {
        const unsealed = unseal(st?.m3u8_url || "", sealKey);
        let url = usableLink(base, unsealed);
        if (!url && st?.domain_name && st?.m3u8_path && String(st.m3u8_path).startsWith("/")) {
          url = `https://${String(st.domain_name).replace(/^https?:\/\//, "").replace(/\/+$/, "")}${st.m3u8_path}`;
        }
        if (!url) return null;
        const topH = maxHeight(st?.qualities);
        return {
          label: st?.label || st?.print_name || "Play4u",
          quality: topH ? `${topH}p` : "HD",
          audio: formatAudio(st?.languages),
          url
        };
      })
      .filter(Boolean);

    const b64Streams = encodeURIComponent(Buffer.from(JSON.stringify(resolvedList)).toString("base64"));

    return {
      id: rawId,
      type: "movie",
      name: title,
      poster,
      background: poster,
      description: item?.overview || $("meta[property='og:description']").attr("content") || "",
      _movieStreamId: `p4u:movie:${b64Streams}`
    };
  } catch (err) {
    console.error("[Play4u Meta]:", err.message);
    return null;
  }
}

async function resolvePlay4uStreams(streamIdStr) {
  const parts = String(streamIdStr).split(":");
  if (parts[0] !== "p4u" || !parts[2]) return [];
  const base = await refreshPlay4uDomain();
  const headers = {
    Referer: `${base}/`,
    Origin: base,
    "User-Agent": USER_AGENT
  };

  try {
    const decoded = JSON.parse(Buffer.from(decodeURIComponent(parts[2]), "base64").toString("utf8"));
    if (parts[1] === "ep") {
      const u = usableLink(base, decoded?.u);
      if (!u) return [];
      return [
        {
          provider: "Play4u",
          server: `Play4u${decoded?.a ? ` • ${decoded.a}` : ""}`,
          quality: decoded?.q || "HD",
          info: decoded?.a || "HLS",
          url: u,
          headers
        }
      ];
    }

    if (parts[1] === "movie" && Array.isArray(decoded)) {
      return decoded
        .filter((s) => s?.url && String(s.url).startsWith("http"))
        .map((s) => ({
          provider: "Play4u",
          server: `Play4u • ${s.label}`,
          quality: s.quality || "HD",
          info: s.audio || s.label,
          url: s.url,
          headers
        }));
    }
  } catch {}

  return [];
}

module.exports = {
  PLAY4U_CATEGORIES,
  fetchPlay4uCatalog,
  getPlay4uMeta,
  resolvePlay4uStreams
};
