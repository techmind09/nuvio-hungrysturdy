const axios = require("axios");
const crypto = require("crypto");

const UA =
  "Mozilla/5.0 (Linux; Android 15; Infinix X6851) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";
const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_KEY = process.env.TMDB_API_KEY || "b030404650f279792a8d3287232358e3";
const DECRYPT_API = "https://enc-dec.app/api";

// Direct MovieFox Manifest Addons (Direct JSON streams)
const MANIFEST_ADDONS = [
  {
    name: "HDHub Volecitor",
    base: "https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAsNDgwcCIsInNvcnQiOiJkZXNjIiwiY29udGVudCI6ImxhdGluLGdlcm1hbixwb3J0dWd1ZXNlLGZyZW5jaCxpdGFsaWFuLGFzaWFuIiwiY2F0YWxvZ3MiOiJmZWF0dXJlZCxwb3B1bGFyIn0"
  },
  {
    name: "FlixNest",
    base: "https://free.flixnest.app/eNqNUctuwjAQ_BefQXKcQKX8SoVWJt40W9Z25EciqPrvNa9CgUNPlnd2RrMzXwIwRnSJNAPThIBT-UXQzH4GwzEF1DaCwzT7sBNtChkXAvqACLEb0GrRCiXVWq6VWp7Zy544YViOPh6fqRYLcZPqdMIPHwijaN83f5BBO4cMZ_oTTK7jbBC0yZxE22uOxQo6vWWEZjeYIW-vBi9To4n31ify7hG5yj7MX8bxn527sAwF7NID6WSvyb_TFxoQRx_S5W5yMZUWgEwJuCeQrN7qdaMkKSWd_FxV9dzEapa-3le1rGqWq5LznVoii9D7YHU6dtQMz_DBOyzYGPxEBgOw7zSXtTGgpWzP3tIEts4QfQ7dqbRbJ2Lz_QPhgdTs"
  }
];

const CASTLE_BASE = "https://api.fstcy.com";
const CASTLE_PKG = "com.external.castle";
const CASTLE_CHANNEL = "IndiaA";
const CASTLE_SIGN_KEY = "ED0955EB04E67A1D9F3305B95454FED485261475";
const CASTLE_PEPPER = "T!BgJB";
const CASTLE_UA = "okhttp/4.9.3";

const VIDEASY_API = "https://api.speedracelight.com";
const VIDZEE_API = "https://player.vidzee.wtf";
const HEXA_API = "https://theemoviedb.hexa.su";
const HEXA_CAP = "https://cap.hexa.su/15d2cf0395";
const VIDFAST_API = "https://vidfast.vc";
const CINEJOY_API = "https://api.shegu.st";
const CINEJOY_BASE = "https://cinejoy.to";
const KISSKH_API = "https://kisskh.nl";
const ANIMESALT_API = "https://animesalt.cx";
const AONEROOM_HOST = "h5-api.aoneroom.com";
const AONEROOM_BASE = `https://${AONEROOM_HOST}`;
const SFLIX_PLAYER = "https://mzfi.me";

let castleKeyCache = { key: "", exp: 0 };
let aoneroomTokenCache = { token: "", exp: 0 };
const tmdbCache = new Map();

const STOP_WORDS = new Set([
  "the", "a", "an", "of", "in", "on", "at", "to", "for", "and", "or", "is", "are", "with", "by"
]);

function normTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/\b(?:season|part|chapter|vol|volume|s|ep|episode)\s*\d+\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanQuery(raw) {
  return String(raw || "")
    .replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ")
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/[:–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleMatches(candidate, target) {
  const c = normTitle(candidate);
  const t = normTitle(target);
  if (!t) return true;
  if (!c) return false;
  if (c === t || c.includes(t) || t.includes(c)) return true;
  const tWords = [...new Set(t.split(" ").filter(w => w.length >= 2 && !STOP_WORDS.has(w)))];
  const cSet = new Set(c.split(" ").filter(w => w.length >= 2 && !STOP_WORDS.has(w)));
  if (!tWords.length) return true;
  const req = tWords.length <= 2 ? tWords.length : Math.min(3, Math.ceil(tWords.length / 2));
  return tWords.filter(w => cSet.has(w)).length >= req;
}

function slugify(s) {
  return String(s || "")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();
}

function detectQuality(text, fallback = "1080p") {
  const s = String(text || "");
  if (/2160p|\b4k\b|uhd/i.test(s)) return "4K";
  if (/1440p|2k/i.test(s)) return "1440p";
  if (/1080p|fhd/i.test(s)) return "1080p";
  if (/720p/i.test(s)) return "720p";
  if (/480p/i.test(s)) return "480p";
  if (/360p/i.test(s)) return "360p";
  return fallback;
}

function isBadUrl(url) {
  if (!/^https?:\/\//i.test(String(url || ""))) return true;
  const low = url.toLowerCase();
  return (
    low.includes("youtube.com") ||
    low.includes("youtu.be") ||
    low.includes("googlevideo.com") ||
    low.includes("/preview/") ||
    low.includes("exoclick") ||
    low.includes("popads") ||
    low.includes(".svg") ||
    low.includes(".ico") ||
    low.endsWith(".zip")
  );
}

async function httpGet(url, headers = {}, timeout = 8000, responseType = undefined) {
  try {
    const res = await axios.get(url, {
      timeout,
      responseType,
      headers: { "User-Agent": UA, ...headers },
      validateStatus: s => s >= 200 && s < 400
    });
    return res.data;
  } catch (_) {
    return null;
  }
}

async function httpPost(url, data, headers = {}, timeout = 8000, responseType = undefined) {
  try {
    const res = await axios.post(url, data, {
      timeout,
      responseType,
      headers: { "User-Agent": UA, ...headers },
      validateStatus: s => s >= 200 && s < 400
    });
    return res.data;
  } catch (_) {
    return null;
  }
}

// =========================================================================
// TMDB Metadata Lookup (IMDb tt... <-> TMDB numeric ID)
// =========================================================================
async function resolveTmdbInfo({ type, imdbId, tmdbId, title, year }) {
  const isTv = type === "series" || type === "tv";
  const cacheKey = `${type}:${imdbId || ""}:${tmdbId || ""}:${title || ""}`;
  const hit = tmdbCache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.val;

  let resolvedTmdb = tmdbId ? String(tmdbId) : "";
  let resolvedImdb = imdbId ? String(imdbId) : "";
  let resolvedTitle = title || "";
  let resolvedYear = year ? String(year).slice(0, 4) : "";
  let origLang = "";
  let isAnime = false;
  let isAsian = false;

  if (!resolvedTmdb && resolvedImdb && /^tt\d+$/.test(resolvedImdb)) {
    const findData = await httpGet(
      `${TMDB_BASE}/find/${resolvedImdb}?api_key=${TMDB_KEY}&external_source=imdb_id`,
      {},
      6000
    );
    const list = isTv
      ? (findData?.tv_results?.length ? findData.tv_results : findData?.movie_results)
      : (findData?.movie_results?.length ? findData.movie_results : findData?.tv_results);
    const first = Array.isArray(list) ? list[0] : null;
    if (first?.id) {
      resolvedTmdb = String(first.id);
      if (!resolvedTitle) resolvedTitle = first.title || first.name || "";
      if (!resolvedYear) resolvedYear = (first.release_date || first.first_air_date || "").slice(0, 4);
      origLang = String(first.original_language || "").toLowerCase();
      const gIds = Array.isArray(first.genre_ids) ? first.genre_ids : [];
      isAnime = gIds.includes(16) && origLang === "ja";
      isAsian = ["ko", "ja", "zh", "th"].includes(origLang);
    }
  } else if (resolvedTmdb && (!resolvedImdb || !resolvedTitle)) {
    const path = isTv ? `tv/${resolvedTmdb}` : `movie/${resolvedTmdb}`;
    const detail = await httpGet(
      `${TMDB_BASE}/${path}?api_key=${TMDB_KEY}&append_to_response=external_ids`,
      {},
      6000
    );
    if (detail) {
      if (!resolvedTitle) resolvedTitle = detail.title || detail.name || "";
      if (!resolvedImdb) resolvedImdb = detail.external_ids?.imdb_id || detail.imdb_id || "";
      if (!resolvedYear) resolvedYear = (detail.release_date || detail.first_air_date || "").slice(0, 4);
      origLang = String(detail.original_language || "").toLowerCase();
      const gIds = (detail.genres || []).map(g => g.id);
      isAnime = gIds.includes(16) && origLang === "ja";
      isAsian = ["ko", "ja", "zh", "th"].includes(origLang);
    }
  }

  const val = {
    type,
    isTv,
    tmdbId: resolvedTmdb,
    imdbId: resolvedImdb,
    title: resolvedTitle,
    query: cleanQuery(resolvedTitle),
    year: resolvedYear,
    origLang,
    isAnime,
    isAsian
  };
  if (tmdbCache.size > 400) tmdbCache.delete(tmdbCache.keys().next().value);
  tmdbCache.set(cacheKey, { val, exp: Date.now() + 600000 });
  return val;
}

// =========================================================================
// 1. CASTLE (api.fstcy.com AES-CBC Multi-Audio)
// =========================================================================
function castleDecrypt(blobB64, keyB64) {
  try {
    const keyBytes = Buffer.from(keyB64, "base64");
    const material = Buffer.concat([keyBytes, Buffer.from(CASTLE_PEPPER, "utf8")]);
    if (material.length < 16) return null;
    const aesKey = material.subarray(0, 16);
    const decipher = crypto.createDecipheriv("aes-128-cbc", aesKey, aesKey);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(String(blobB64).trim(), "base64")),
      decipher.final()
    ]);
    return decrypted.toString("utf8");
  } catch (_) {
    return null;
  }
}

function castleUnwrap(raw, keyB64) {
  const blob = typeof raw === "object" && raw?.data ? raw.data : raw;
  if (!blob || typeof blob !== "string") return null;
  const plain = castleDecrypt(blob, keyB64);
  if (!plain) return null;
  try {
    const parsed = JSON.parse(plain);
    return parsed?.data || parsed;
  } catch (_) {
    return null;
  }
}

async function getCastleSecurityKey() {
  if (castleKeyCache.key && castleKeyCache.exp > Date.now()) return castleKeyCache.key;
  const url = `${CASTLE_BASE}/v0.1/system/getSecurityKey/1?channel=${CASTLE_CHANNEL}&clientType=1&lang=en-US`;
  const data = await httpGet(url, { "User-Agent": CASTLE_UA, Accept: "application/json", Referer: `${CASTLE_BASE}/` }, 6000);
  const key = String(data?.data || "").trim();
  if (key) castleKeyCache = { key, exp: Date.now() + 1800000 };
  return key || null;
}

async function fetchCastle(ctx) {
  if (!ctx.query) return [];
  const key = await getCastleSecurityKey();
  if (!key) return [];
  const hdrs = { "User-Agent": CASTLE_UA, Accept: "application/json", Referer: `${CASTLE_BASE}/` };

  const searchRaw = await httpGet(
    `${CASTLE_BASE}/film-api/v1.1.0/movie/searchByKeyword?channel=${CASTLE_CHANNEL}&clientType=1&keyword=${encodeURIComponent(ctx.query)}&lang=en-US&mode=1&packageName=${CASTLE_PKG}&page=1&size=20`,
    hdrs,
    7000
  );
  const search = castleUnwrap(searchRaw, key);
  const rows = Array.isArray(search?.rows) ? search.rows : [];
  const match = rows
    .filter(r => titleMatches(r?.title, ctx.title))
    .sort((a, b) => (normTitle(b.title) === normTitle(ctx.title) ? 1 : 0) - (normTitle(a.title) === normTitle(ctx.title) ? 1 : 0))[0];
  if (!match) return [];

  let castleId = String(match.id || match.redirectId || "");
  if (!castleId) return [];

  const detailUrl = id =>
    `${CASTLE_BASE}/film-api/v1.9.9/movie?channel=${CASTLE_CHANNEL}&clientType=1&lang=en-US&movieId=${id}&packageName=${CASTLE_PKG}`;
  let detail = castleUnwrap(await httpGet(detailUrl(castleId), hdrs, 7000), key);
  if (!detail) return [];

  if (ctx.isTv && Array.isArray(detail.seasons)) {
    const sObj = detail.seasons.find(s => Number(s.number) === ctx.season);
    if (sObj?.movieId) {
      castleId = String(sObj.movieId);
      const sDetail = castleUnwrap(await httpGet(detailUrl(castleId), hdrs, 7000), key);
      if (sDetail) detail = sDetail;
    }
  }

  const eps = Array.isArray(detail.episodes) ? detail.episodes : [];
  const epObj = ctx.isTv ? eps.find(e => Number(e.number) === ctx.episode) : eps[0];
  const epId = String(epObj?.id || "");
  if (!epId) return [];

  const trackList = [];
  const seenTracks = new Set();
  for (const arr of [epObj?.tracks, detail.tracks, detail.languages]) {
    if (!Array.isArray(arr)) continue;
    for (const t of arr) {
      const lid = String(t.languageId || t.id || "").trim();
      const lname = String(t.languageName || t.lanName || t.name || t.abbreviate || "").trim();
      const k = `${lid}|${lname}`.toLowerCase();
      if ((lid || lname) && !seenTracks.has(k)) {
        seenTracks.add(k);
        trackList.push({ lid, lname });
      }
    }
  }
  if (!trackList.length) trackList.push({ lid: "", lname: "Multi" });

  const videoUrl = `${CASTLE_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=${CASTLE_PKG}&channel=${CASTLE_CHANNEL}&lang=en-US`;
  const qMap = { 3: "1080p", 2: "720p" };
  const calls = [];
  for (const resCode of [3, 2]) {
    for (const tr of trackList.slice(0, 5)) {
      const body = {
        mode: "1",
        appMarket: "GuanWang",
        clientType: "1",
        woolUser: "false",
        apkSignKey: CASTLE_SIGN_KEY,
        androidVersion: "13",
        movieId: castleId,
        episodeId: epId,
        isNewUser: "true",
        resolution: String(resCode),
        packageName: CASTLE_PKG
      };
      if (tr.lid) body.languageId = tr.lid;
      calls.push(
        httpPost(videoUrl, body, { ...hdrs, "Content-Type": "application/json; charset=utf-8" }, 7000).then(raw => {
          const d = castleUnwrap(raw, key);
          const u = String(d?.videoUrl || d?.url || "").trim();
          if (isBadUrl(u)) return null;
          return {
            server: "🍿 Castle",
            provider: "MovieFox · Castle",
            quality: qMap[resCode] || "HD",
            info: `Castle • ${qMap[resCode]}${tr.lname ? ` • 🎧 ${tr.lname}` : ""}`,
            url: u,
            headers: { "User-Agent": CASTLE_UA, Referer: `${CASTLE_BASE}/` }
          };
        })
      );
    }
  }
  const results = (await Promise.all(calls)).filter(Boolean);
  return results;
}

// =========================================================================
// 2. MOVIEBOX (Aoneroom H5 Multi-Audio BFF)
// =========================================================================
async function getAoneroomToken() {
  if (aoneroomTokenCache.token && aoneroomTokenCache.exp > Date.now()) return aoneroomTokenCache.token;
  try {
    const res = await axios.get(`${AONEROOM_BASE}/wefeed-h5api-bff/app/get-latest-app-pkgs?app_name=moviebox`, {
      timeout: 6000,
      headers: { "User-Agent": UA }
    });
    const xUser = res.headers["x-user"];
    const tok = xUser ? JSON.parse(xUser)?.token : "";
    if (tok) aoneroomTokenCache = { token: tok, exp: Date.now() + 1800000 };
    return tok || null;
  } catch (_) {
    return null;
  }
}

async function fetchMovieBox(ctx) {
  if (!ctx.query) return [];
  const token = await getAoneroomToken();
  if (!token) return [];

  const hdrs = {
    "X-Client-Info": '{"timezone":"Asia/Kolkata"}',
    "Accept-Language": "en-IN,hi;q=0.9,en;q=0.8",
    Accept: "application/json",
    Referer: `${SFLIX_PLAYER}/`,
    Host: AONEROOM_HOST,
    Authorization: `Bearer ${token}`,
    "User-Agent": UA,
    "x-vip-restrict": "0",
    "x-no-high-risk-restrict": "0"
  };

  const wantType = ctx.isTv ? 2 : 1;
  const searchData = await httpPost(
    `${AONEROOM_BASE}/wefeed-h5api-bff/subject/search`,
    { keyword: ctx.query, page: 1, perPage: 15, subjectType: wantType },
    hdrs,
    7000
  );
  const items = searchData?.data?.data?.items || searchData?.data?.items || [];
  const matches = items.filter(it => titleMatches(it.title || it.name, ctx.title)).slice(0, 3);
  if (!matches.length) return [];

  const se = ctx.isTv ? ctx.season : 0;
  const ep = ctx.isTv ? ctx.episode : 0;
  const detailType = ctx.isTv ? "/tv/detail" : "/movie/detail";
  const out = [];

  await Promise.all(
    matches.map(async item => {
      const sid = String(item.subjectId || item.id || "").trim();
      if (!sid) return;
      const detailPath = String(item.detailPath || slugify(ctx.query) || "");
      const params = `subjectId=${sid}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}&streamSignType=1`;
      const playHdrs = {
        ...hdrs,
        Referer: `${SFLIX_PLAYER}/spa/videoPlayPage/movies/${detailPath}?id=${sid}&type=${detailType}&lang=en`,
        Origin: SFLIX_PLAYER
      };
      const playRes = await httpGet(`${AONEROOM_BASE}/wefeed-h5api-bff/subject/play?${params}`, playHdrs, 7000);
      const pData = playRes?.data?.data || playRes?.data;
      const langNote = item.lanName || item.language || "";

      const emitList = (arr, kind) => {
        if (!Array.isArray(arr)) return;
        for (const s of arr) {
          if (s.vipLocked) continue;
          const u = String(s.url || "").trim();
          if (isBadUrl(u)) continue;
          const resList = String(s.resolutions || "")
            .split(",")
            .map(n => parseInt(n.trim(), 10))
            .filter(Boolean);
          const maxQ = resList.length ? `${Math.max(...resList)}p` : (s.resolution ? `${s.resolution}p` : "1080p");
          const stHdrs = { "User-Agent": UA, Origin: SFLIX_PLAYER, Referer: `${SFLIX_PLAYER}/` };
          if (s.signCookie) {
            stHdrs[s.signHeaderKey || "X-MB-Token"] = s.signCookie;
            stHdrs.Cookie = s.signCookie;
          }
          out.push({
            server: "🍿 MovieBox",
            provider: "MovieFox · MovieBox",
            quality: detectQuality(maxQ, maxQ),
            info: `MovieBox • ${kind} ${maxQ}${langNote ? ` • 🎧 ${langNote}` : ""}`,
            url: u,
            headers: stHdrs
          });
        }
      };

      emitList(pData?.hls, "HLS");
      emitList(pData?.dash, "DASH");
      emitList(pData?.streams, "MP4");
    })
  );
  return out;
}

// =========================================================================
// 3. VIDEASY (Multi-Server including Hindi)
// =========================================================================
async function fetchVideasy(ctx) {
  if (!ctx.tmdbId || !ctx.query) return [];
  const hdrs = { Accept: "*/*", Origin: "https://player.videasy.net", Referer: "https://player.videasy.net/" };
  const seedData = await httpGet(`${VIDEASY_API}/seed?mediaId=${ctx.tmdbId}`, hdrs, 6000);
  const seed = seedData?.seed;
  if (!seed) return [];

  const encTitle = encodeURIComponent(encodeURIComponent(ctx.query));
  const srvs = ["hindi", "myflixerzupcloud", "m4uhd", "hdmovie", "cdn", "superflix"];
  const out = [];

  await Promise.all(
    srvs.map(async srv => {
      const apiUrl = ctx.isTv
        ? `${VIDEASY_API}/${srv}/sources-with-title?title=${encTitle}&mediaType=tv&tmdbId=${ctx.tmdbId}&episodeId=${ctx.episode}&seasonId=${ctx.season}&imdbId=${ctx.imdbId}&enc=2&seed=${seed}`
        : `${VIDEASY_API}/${srv}/sources-with-title?title=${encTitle}&mediaType=movie&tmdbId=${ctx.tmdbId}&imdbId=${ctx.imdbId}&enc=2&seed=${seed}`;
      const encData = await httpGet(apiUrl, hdrs, 6500, "text");
      if (!encData || typeof encData !== "string") return;
      const dec = await httpPost(`${DECRYPT_API}/dec-videasy`, { text: encData, id: Number(ctx.tmdbId), seed }, {}, 6500);
      const sources = dec?.result?.sources;
      if (!Array.isArray(sources)) return;
      for (const s of sources) {
        const u = String(s.url || "").trim();
        if (isBadUrl(u)) continue;
        const q = detectQuality(s.quality, "1080p");
        const lang = s.lang || s.language || (srv === "hindi" ? "Hindi" : "");
        out.push({
          server: "⚡ Videasy",
          provider: "MovieFox · Videasy",
          quality: q,
          info: `Videasy [${srv.toUpperCase()}] • ${q}${lang ? ` • 🎧 ${lang}` : ""}`,
          url: u,
          headers: { "User-Agent": UA, Origin: "https://player.videasy.net", Referer: "https://player.videasy.net/" }
        });
      }
    })
  );
  return out;
}

// =========================================================================
// 4. VIDZEE (AES-256-CBC Multi-Server)
// =========================================================================
function decryptVidzeeUrl(encLink) {
  if (!encLink) return "";
  if (/^https?:\/\//i.test(encLink)) return encLink;
  try {
    const rawKey = Buffer.from("QTdrUDl4TTJRdjhMcjROejFIdDZZYzNCdzVKZjBEc1U=", "base64").toString("utf8");
    const secretKey = Buffer.from(rawKey.padEnd(32, "\0"), "utf8").subarray(0, 32);
    const decoded = Buffer.from(encLink, "base64").toString("utf8");
    const [ivB64, ctB64] = decoded.split(":", 2);
    if (!ivB64 || !ctB64) return "";
    const iv = Buffer.from(ivB64, "base64");
    const ct = Buffer.from(ctB64, "base64");
    const decipher = crypto.createDecipheriv("aes-256-cbc", secretKey, iv);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch (_) {
    return "";
  }
}

async function fetchVidZee(ctx) {
  if (!ctx.tmdbId) return [];
  const out = [];
  await Promise.all(
    [0, 1, 2, 3, 4, 5, 6, 7].map(async sr => {
      const apiUrl = ctx.isTv
        ? `${VIDZEE_API}/api/server?id=${ctx.tmdbId}&sr=${sr}&ss=${ctx.season}&ep=${ctx.episode}`
        : `${VIDZEE_API}/api/server?id=${ctx.tmdbId}&sr=${sr}`;
      const json = await httpGet(apiUrl, { Referer: `${VIDZEE_API}/` }, 6500);
      if (!json) return;

      const nodes = [];
      if (Array.isArray(json.url)) nodes.push(...json.url);
      if (Array.isArray(json.sources)) nodes.push(...json.sources);
      if (typeof json.url === "string" && /^https?:\/\//i.test(json.url)) {
        nodes.push({ url: json.url, name: `Server ${sr}` });
      }
      for (const obj of nodes) {
        const decUrl = decryptVidzeeUrl(obj.link || obj.url);
        if (isBadUrl(decUrl)) continue;
        const lang = obj.lang || obj.language || "";
        const lbl = obj.name || `Srv ${sr}`;
        out.push({
          server: "⚡ VidZee",
          provider: "MovieFox · VidZee",
          quality: detectQuality(lbl, "1080p"),
          info: `VidZee • ${lbl}${lang ? ` • 🎧 ${lang}` : ""}`,
          url: decUrl,
          headers: { "User-Agent": UA, Referer: `${VIDZEE_API}/` }
        });
      }
    })
  );
  return out;
}

// =========================================================================
// 5. HEXA (Challenge + Decrypt API)
// =========================================================================
async function fetchHexa(ctx) {
  if (!ctx.tmdbId) return [];
  const cHdrs = { Origin: "https://hexa.su", Referer: "https://hexa.su/", "Content-Type": "application/json" };
  const challenge = await httpPost(`${HEXA_CAP}/challenge`, {}, cHdrs, 6000);
  if (!challenge) return [];
  const solved = await httpPost(`${DECRYPT_API}/enc-hexa`, { challenge_data: challenge }, cHdrs, 6000);
  if (!solved?.result) return [];
  const redeemed = await httpPost(`${HEXA_CAP}/redeem`, solved.result, cHdrs, 6000);
  const token = redeemed?.token;
  if (!token) return [];

  const keyHex = crypto.randomBytes(32).toString("hex");
  const mediaPath = ctx.isTv
    ? `tv/${ctx.tmdbId}/season/${ctx.season}/episode/${ctx.episode}`
    : `movie/${ctx.tmdbId}`;
  const encData = await httpGet(
    `${HEXA_API}/api/tmdb/${mediaPath}/images`,
    {
      Accept: "text/plain",
      "X-Api-Key": keyHex,
      "X-Fingerprint-Lite": "e9136c41504646444",
      Referer: "https://hexa.su/",
      "X-Cap-Token": token
    },
    7000,
    "text"
  );
  if (!encData || typeof encData !== "string") return [];
  const dec = await httpPost(`${DECRYPT_API}/dec-hexa`, { text: encData, key: keyHex }, { "Content-Type": "application/json" }, 6500);
  const sources = dec?.result?.sources;
  if (!Array.isArray(sources)) return [];

  return sources
    .filter(s => !isBadUrl(s.url))
    .map(s => ({
      server: "⚡ Hexa",
      provider: "MovieFox · Hexa",
      quality: "1080p",
      info: `Hexa • ${s.server || "HLS"}`,
      url: s.url,
      headers: { "User-Agent": UA, Referer: "https://hexa.su/" }
    }));
}

// =========================================================================
// 6. VIDFAST
// =========================================================================
async function fetchVidFast(ctx) {
  if (!ctx.tmdbId) return [];
  const hdrs = { Referer: `${VIDFAST_API}/`, "X-Requested-With": "XMLHttpRequest" };
  const pageUrl = ctx.isTv
    ? `${VIDFAST_API}/tv/${ctx.tmdbId}/${ctx.season}/${ctx.episode}/`
    : `${VIDFAST_API}/movie/${ctx.tmdbId}/`;
  const html = await httpGet(pageUrl, hdrs, 7000, "text");
  if (!html || typeof html !== "string") return [];
  const match = html.match(/\\"(?:en|token)\\":\\"(.*?)\\"/);
  if (!match?.[1]) return [];

  const decInfo = await httpGet(`${DECRYPT_API}/enc-vidfast?text=${encodeURIComponent(match[1])}`, hdrs, 6000);
  const r = decInfo?.result;
  if (!r?.servers || !r?.stream) return [];

  const postHdrs = { ...hdrs, "X-CSRF-Token": r.token || "" };
  const srvEnc = await httpPost(r.servers, null, postHdrs, 6000, "text");
  if (!srvEnc) return [];
  const srvDec = await httpPost(`${DECRYPT_API}/dec-vidfast`, { text: srvEnc }, {}, 6000);
  const srvArr = Array.isArray(srvDec?.result) ? srvDec.result.slice(0, 4) : [];
  const out = [];

  await Promise.all(
    srvArr.map(async sObj => {
      if (!sObj?.data) return;
      const stEnc = await httpPost(`${r.stream}/${sObj.data}`, null, postHdrs, 6000, "text");
      if (!stEnc) return;
      const stDec = await httpPost(`${DECRYPT_API}/dec-vidfast`, { text: stEnc }, {}, 6000);
      const stRes = stDec?.result;
      if (!stRes?.url || isBadUrl(stRes.url)) return;
      out.push({
        server: "⚡ VidFast",
        provider: "MovieFox · VidFast",
        quality: stRes["4kAvailable"] ? "4K" : "1080p",
        info: `VidFast • ${sObj.name || "Server"} ${stRes.description || ""}`.trim(),
        url: stRes.url,
        headers: { "User-Agent": UA, Referer: `${VIDFAST_API}/` }
      });
    })
  );
  return out;
}

// =========================================================================
// 7. CINEJOY
// =========================================================================
async function fetchCineJoy(ctx) {
  if (!ctx.tmdbId || !ctx.query) return [];
  const hdrs = { Accept: "*/*", Origin: CINEJOY_BASE, Referer: `${CINEJOY_BASE}/` };
  const srvData = await httpGet(`${CINEJOY_API}/servers`, hdrs, 6000);
  const srvs = Array.isArray(srvData?.servers) ? srvData.servers.slice(0, 3) : [];
  const typeParam = ctx.isTv ? "series" : "movie";
  const out = [];

  await Promise.all(
    srvs.map(async sItem => {
      const srv = sItem?.name;
      if (!srv) return;
      let targetUrl = `${CINEJOY_API}/?title=${encodeURIComponent(ctx.query)}&type=${typeParam}&imdb=${ctx.imdbId}&tmdb=${ctx.tmdbId}&server=${srv}`;
      if (ctx.isTv) targetUrl += `&season=${ctx.season}&episode=${ctx.episode}`;

      const enc = await httpGet(`${DECRYPT_API}/enc-cinejoy?url=${encodeURIComponent(targetUrl)}`, {}, 6000);
      const dataB64 = enc?.result?.data;
      const state = enc?.result?.state;
      if (!dataB64 || !state) return;

      const bodyBuf = Buffer.from(dataB64, "base64url");
      const respBuf = await httpPost(
        `${CINEJOY_API}/g`,
        bodyBuf,
        { ...hdrs, "Content-Type": "application/octet-stream" },
        7000,
        "arraybuffer"
      );
      if (!respBuf) return;

      const b64Out = Buffer.from(respBuf).toString("base64url");
      const dec = await httpPost(`${DECRYPT_API}/dec-cinejoy`, { text: b64Out, state }, {}, 6500);
      const streams = dec?.result?.data?.stream;
      if (!Array.isArray(streams)) return;

      for (const st of streams) {
        if (st.playlist && !isBadUrl(st.playlist)) {
          out.push({
            server: "🎬 CineJoy",
            provider: "MovieFox · CineJoy",
            quality: "1080p",
            info: `CineJoy • ${srv}`,
            url: st.playlist,
            headers: { "User-Agent": UA, Referer: `${CINEJOY_BASE}/` }
          });
        }
        if (st.qualities && typeof st.qualities === "object") {
          for (const [qKey, qObj] of Object.entries(st.qualities)) {
            if (qObj?.url && !isBadUrl(qObj.url)) {
              out.push({
                server: "🎬 CineJoy",
                provider: "MovieFox · CineJoy",
                quality: detectQuality(qKey, "1080p"),
                info: `CineJoy • ${srv} (${qKey})`,
                url: qObj.url,
                headers: { "User-Agent": UA, Referer: `${CINEJOY_BASE}/` }
              });
            }
          }
        }
      }
    })
  );
  return out;
}

// =========================================================================
// 8. SHOWBOX ULTRA (febapi.nuvioapp.space)
// =========================================================================
async function fetchShowBox(ctx) {
  const idParam = ctx.imdbId || ctx.tmdbId;
  if (!idParam) return [];
  const endpoints = [];
  if (ctx.imdbId) {
    endpoints.push(
      ctx.isTv
        ? `https://febapi.nuvioapp.space/api/media/tv/${ctx.imdbId}/season/${ctx.season}/episode/${ctx.episode}`
        : `https://febapi.nuvioapp.space/api/media/movie/${ctx.imdbId}`
    );
  }
  if (ctx.tmdbId) {
    endpoints.push(
      ctx.isTv
        ? `https://febapi.nuvioapp.space/api/media/tv/${ctx.tmdbId}/season/${ctx.season}/episode/${ctx.episode}`
        : `https://febapi.nuvioapp.space/api/media/movie/${ctx.tmdbId}`
    );
  }

  const hdrs = { Accept: "application/json", Referer: "https://www.showbox.media/" };
  if (process.env.FEBBOX_COOKIE) {
    hdrs.Cookie = process.env.FEBBOX_COOKIE.includes("=")
      ? process.env.FEBBOX_COOKIE
      : `ui=${process.env.FEBBOX_COOKIE}`;
  }

  for (const epUrl of [...new Set(endpoints)]) {
    const root = await httpGet(epUrl, hdrs, 7500);
    if (!root || typeof root !== "object") continue;
    const out = [];

    const versions = root.versions || root.data?.versions;
    if (Array.isArray(versions)) {
      for (const v of versions.slice(0, 10)) {
        const vName = String(v.name || "ShowBox").slice(0, 42);
        const lang = v.lang || v.language || v.audio || "";
        if (v.links && typeof v.links === "object") {
          for (const [qKey, u] of Object.entries(v.links)) {
            if (!isBadUrl(u)) {
              out.push({
                server: "🍿 ShowBox",
                provider: "MovieFox · ShowBox",
                quality: detectQuality(qKey, "1080p"),
                info: `ShowBox • ${vName} ${qKey}${lang ? ` • 🎧 ${lang}` : ""}`,
                url: u,
                headers: { "User-Agent": UA, Referer: "https://www.showbox.media/" }
              });
            }
          }
        }
        if (v.url && !isBadUrl(v.url)) {
          out.push({
            server: "🍿 ShowBox",
            provider: "MovieFox · ShowBox",
            quality: detectQuality(vName, "1080p"),
            info: `ShowBox • ${vName}${lang ? ` • 🎧 ${lang}` : ""}`,
            url: v.url,
            headers: { "User-Agent": UA, Referer: "https://www.showbox.media/" }
          });
        }
      }
    }

    const streams = root.streams || root.sources;
    if (Array.isArray(streams)) {
      for (const s of streams.slice(0, 10)) {
        if (!isBadUrl(s?.url)) {
          const lbl = s.quality || s.title || "HD";
          out.push({
            server: "🍿 ShowBox",
            provider: "MovieFox · ShowBox",
            quality: detectQuality(lbl, "1080p"),
            info: `ShowBox • ${lbl}`,
            url: s.url,
            headers: { "User-Agent": UA, Referer: "https://www.showbox.media/" }
          });
        }
      }
    }
    if (out.length) return out;
  }
  return [];
}

// =========================================================================
// 9. KISSKH (K-Drama / C-Drama / Asian)
// =========================================================================
async function fetchKissKH(ctx) {
  if (!ctx.query) return [];
  const arr = await httpGet(
    `${KISSKH_API}/api/DramaList/Search?q=${encodeURIComponent(ctx.query)}&type=${ctx.isTv ? 1 : 2}`,
    { Referer: `${KISSKH_API}/` },
    6500
  );
  if (!Array.isArray(arr) || !arr.length) return [];
  const hit = arr.find(o => titleMatches(o.title, ctx.title));
  if (!hit?.id) return [];

  const detail = await httpGet(`${KISSKH_API}/api/DramaList/Drama/${hit.id}?isq=false`, { Referer: `${KISSKH_API}/` }, 6500);
  const eps = Array.isArray(detail?.episodes) ? detail.episodes : [];
  const epObj = ctx.isTv ? eps.find(e => Number(e.number) === ctx.episode) : eps[0];
  if (!epObj?.id) return [];

  const keyRes = await httpGet(`${DECRYPT_API}/enc-kisskh?text=${epObj.id}&type=vid`, {}, 6000);
  const kkey = keyRes?.result;
  if (!kkey) return [];

  const src = await httpGet(
    `${KISSKH_API}/api/DramaList/Episode/${epObj.id}.png?err=false&ts=&time=&kkey=${kkey}`,
    { Referer: `${KISSKH_API}/` },
    6500
  );
  const out = [];
  for (const vUrl of [src?.Video, src?.ThirdParty]) {
    if (!isBadUrl(vUrl)) {
      out.push({
        server: "🎭 KissKH",
        provider: "MovieFox · KissKH",
        quality: "1080p",
        info: "KissKH • Asian HLS",
        url: vUrl,
        headers: { "User-Agent": UA, Referer: `${KISSKH_API}/` }
      });
    }
  }
  return out;
}

// =========================================================================
// 10. ANIMESALT (Hindi / Multi Anime)
// =========================================================================
async function fetchAnimeSalt(ctx) {
  const slug = slugify(ctx.query);
  if (!slug) return [];
  const pageUrl = ctx.isTv
    ? `${ANIMESALT_API}/episode/${slug}-${ctx.season}x${ctx.episode}/`
    : `${ANIMESALT_API}/movies/${slug}/`;
  const html = await httpGet(pageUrl, { Referer: `${ANIMESALT_API}/` }, 6500, "text");
  if (!html || typeof html !== "string") return [];

  const m = html.match(/src="(https:\/\/as-cdn\d+\.top\/video\/([a-f0-9]+))"/i);
  if (!m) return [];
  const cdn = m[1].split("/video/")[0];
  const hash = m[2];
  const form = new URLSearchParams({ hash, r: `${ANIMESALT_API}/` }).toString();
  const data = await httpPost(
    `${cdn}/player/index.php?data=${hash}&do=getVideo`,
    form,
    {
      Referer: `${ANIMESALT_API}/`,
      Origin: cdn,
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    6500
  );
  const m3u8 = data?.videoSource || data?.securedLink;
  if (isBadUrl(m3u8)) return [];
  return [
    {
      server: "⛩️ AnimeSalt",
      provider: "MovieFox · AnimeSalt",
      quality: "1080p",
      info: "AnimeSalt • Multi-Audio HLS",
      url: m3u8,
      headers: { "User-Agent": UA, Referer: `${ANIMESALT_API}/` }
    }
  ];
}

// =========================================================================
// 11. MOVIEFOX MANIFEST ADDONS (HDHub Volecitor + FlixNest)
// =========================================================================
async function fetchManifestAddon(addon, ctx) {
  if (!ctx.imdbId) return [];
  const streamUrl = ctx.isTv
    ? `${addon.base}/stream/series/${ctx.imdbId}:${ctx.season}:${ctx.episode}.json`
    : `${addon.base}/stream/movie/${ctx.imdbId}.json`;
  const data = await httpGet(streamUrl, { Accept: "application/json" }, 7500);
  const streams = Array.isArray(data?.streams) ? data.streams : [];
  const out = [];

  for (const s of streams.slice(0, 12)) {
    const u = String(s.url || "").trim();
    if (isBadUrl(u)) continue;
    const desc = String(s.description || s.title || s.name || addon.name).trim();
    const reqHdrs = {
      ...(s.behaviorHints?.headers || {}),
      ...(s.behaviorHints?.proxyHeaders?.request || {})
    };
    out.push({
      server: `🚀 ${addon.name}`,
      provider: `MovieFox · ${addon.name}`,
      quality: detectQuality(`${s.name || ""} ${desc}`, "1080p"),
      info: desc,
      url: u,
      headers: reqHdrs
    });
  }
  return out;
}

// =========================================================================
// 12. DIRECT HOST RESOLVERS (Pixeldrain / FastDL / HubCloud / GDFlix)
//     Used by HDHub4u, VegaMovies & MoviesDrive
// =========================================================================
async function resolveHostLink(sourceLabel, hostUrl, referer) {
  if (isBadUrl(hostUrl)) return [];
  const low = hostUrl.toLowerCase();

  // Direct media
  if (/\.(m3u8|mp4|mkv|mpd)(\?|$)/i.test(low) || low.includes("googleusercontent.com") || low.includes(".r2.dev/")) {
    return [{
      server: sourceLabel,
      provider: `MovieFox · ${sourceLabel}`,
      quality: detectQuality(hostUrl, "1080p"),
      info: `${sourceLabel} • Direct`,
      url: hostUrl,
      headers: { "User-Agent": UA, Referer: referer }
    }];
  }

  // Pixeldrain direct API
  if (low.includes("pixeldrain.")) {
    const id = hostUrl.split("?")[0].split("#")[0].split("/").pop();
    if (id && id.length >= 6) {
      return [{
        server: sourceLabel,
        provider: `MovieFox · ${sourceLabel}`,
        quality: "1080p",
        info: `${sourceLabel} • Pixeldrain Direct`,
        url: `https://pixeldrain.com/api/file/${id}`,
        headers: { "User-Agent": UA, Referer: "https://pixeldrain.com/" }
      }];
    }
  }

  // FastDL / HubCDN direct Google redirect extraction
  if (low.includes("fastdl.") || low.includes("hubcdn.")) {
    const html = await httpGet(hostUrl, { Referer: referer }, 6500, "text");
    if (typeof html === "string") {
      const reMatch = html.match(/var\s+reurl\s*=\s*"([^"]+)"/) ||
        html.match(/'(https:\/\/(?:fastdl|hubcdn)\.[^']*dl\.php\?link=[^']+)'/);
      if (reMatch?.[1]) {
        let carrier = reMatch[1];
        const rParam = carrier.match(/[?&]r=([A-Za-z0-9+/=_-]+)/)?.[1];
        if (rParam) {
          try { carrier = Buffer.from(rParam, "base64").toString("utf8"); } catch (_) {}
        }
        const gLink = carrier.match(/link=(https?:\/\/[^&"']+)/)?.[1];
        if (gLink) {
          const direct = decodeURIComponent(gLink);
          if (!isBadUrl(direct)) {
            return [{
              server: sourceLabel,
              provider: `MovieFox · ${sourceLabel}`,
              quality: "1080p",
              info: `${sourceLabel} • FastDL G-Direct`,
              url: direct,
              headers: { "User-Agent": UA }
            }];
          }
        }
      }
    }
  }

  // HubCloud / V-Cloud / GDFlix HTML direct link scan
  if (low.includes("hubcloud.") || low.includes("vcloud.") || low.includes("gdflix.")) {
    const html = await httpGet(hostUrl, { Referer: referer }, 6500, "text");
    if (typeof html === "string") {
      const out = [];
      const fslRegex = /href=["'](https?:\/\/[^"']+(?:googleusercontent\.com|r2\.dev|fsl\.|pixeldrain\.com\/u\/|pixeldrain\.dev\/u\/|workers\.dev)[^"']*)["']/gi;
      let m;
      while ((m = fslRegex.exec(html)) !== null && out.length < 3) {
        let u = m[1].replace(/&amp;/g, "&");
        if (u.includes("pixeldrain.") && u.includes("/u/")) {
          const pid = u.split("/u/")[1].split(/[?#]/)[0];
          u = `https://pixeldrain.com/api/file/${pid}`;
        }
        if (!isBadUrl(u)) {
          out.push({
            server: sourceLabel,
            provider: `MovieFox · ${sourceLabel}`,
            quality: detectQuality(html.slice(Math.max(0, m.index - 120), m.index + 80), "1080p"),
            info: `${sourceLabel} • Cloud Direct`,
            url: u,
            headers: { "User-Agent": UA, Referer: hostUrl }
          });
        }
      }
      if (out.length) return out;
    }
  }
  return [];
}

// =========================================================================
// 13. HDHUB4U (Pingora Search API -> Direct Hosts)
// =========================================================================
async function fetchHDHub4u(ctx) {
  const q = ctx.imdbId || ctx.query;
  if (!q) return [];
  const domain = "https://new18.hdhub4u.cl";
  const search = await httpGet(
    `https://search.pingora.fyi/collections/post/documents/search?q=${encodeURIComponent(q)}&query_by=post_title,category,stars,director,imdb_id&limit=4`,
    { Referer: `${domain}/` },
    6500
  );
  const hits = Array.isArray(search?.hits) ? search.hits : [];
  const docObj = hits
    .map(h => h.document)
    .find(d => d?.permalink && ((ctx.imdbId && d.imdb_id === ctx.imdbId) || titleMatches(d.post_title, ctx.title)));
  if (!docObj?.permalink) return [];

  const pageUrl = docObj.permalink.startsWith("http")
    ? docObj.permalink
    : `${domain}/${docObj.permalink.replace(/^\/+/, "")}`;
  const html = await httpGet(pageUrl, { Referer: `${domain}/` }, 7000, "text");
  if (typeof html !== "string") return [];

  const hostLinks = new Set();
  const re = /href=["'](https?:\/\/[^"']+(?:hubcloud|vcloud|gdflix|pixeldrain|fastdl|hubcdn)[^"']*)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null && hostLinks.size < 4) {
    hostLinks.add(m[1].replace(/&amp;/g, "&"));
  }
  const resolved = await Promise.all([...hostLinks].map(u => resolveHostLink("🚀 HDHub4u", u, pageUrl)));
  return resolved.flat();
}

// =========================================================================
// 14. MOVIESDRIVE (search.php JSON -> Direct Hosts)
// =========================================================================
async function fetchMoviesDrive(ctx) {
  const q = ctx.imdbId || ctx.query;
  if (!q) return [];
  const domain = "https://new6.moviesdrive.cyou";
  const search = await httpGet(`${domain}/search.php?q=${encodeURIComponent(q)}`, { Referer: `${domain}/` }, 6500);
  const hits = Array.isArray(search?.hits) ? search.hits : [];
  const docObj = hits
    .map(h => h.document)
    .find(d => d?.permalink && ((ctx.imdbId && d.imdb_id === ctx.imdbId) || titleMatches(d.post_title, ctx.title)));
  if (!docObj?.permalink) return [];

  const pageUrl = docObj.permalink.startsWith("http")
    ? docObj.permalink
    : `${domain}/${docObj.permalink.replace(/^\/+/, "")}`;
  const html = await httpGet(pageUrl, { Referer: `${domain}/` }, 7000, "text");
  if (typeof html !== "string") return [];

  const hostLinks = new Set();
  const re = /href=["'](https?:\/\/[^"']+(?:hubcloud|vcloud|gdflix|pixeldrain|fastdl|hubcdn)[^"']*)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null && hostLinks.size < 4) {
    hostLinks.add(m[1].replace(/&amp;/g, "&"));
  }
  const resolved = await Promise.all([...hostLinks].map(u => resolveHostLink("🚀 MoviesDrive", u, pageUrl)));
  return resolved.flat();
}

// =========================================================================
// MAIN AGGREGATOR EXPORT: getStreams({ type, imdbId, tmdbId, title, year, season, episode })
// =========================================================================
async function getStreams({ type, imdbId = "", tmdbId = "", title = "", year = "", season = 1, episode = 1 }) {
  const meta = await resolveTmdbInfo({ type, imdbId, tmdbId, title, year });
  const ctx = {
    ...meta,
    season: Number(season) || 1,
    episode: Number(episode) || 1
  };

  const tasks = [
    fetchCastle(ctx),
    fetchMovieBox(ctx),
    fetchVideasy(ctx),
    fetchVidZee(ctx),
    fetchHexa(ctx),
    fetchVidFast(ctx),
    fetchCineJoy(ctx),
    fetchShowBox(ctx),
    fetchHDHub4u(ctx),
    fetchMoviesDrive(ctx),
    ...MANIFEST_ADDONS.map(addon => fetchManifestAddon(addon, ctx))
  ];

  // Run Asian / Anime specialized MovieFox servers when relevant
  if (ctx.isAsian || ctx.isTv) tasks.push(fetchKissKH(ctx));
  if (ctx.isAnime || /anime|naruto|one piece|dragon ball|jujutsu|demon slayer/i.test(ctx.title)) {
    tasks.push(fetchAnimeSalt(ctx));
  }

  const settled = await Promise.allSettled(tasks);
  const out = [];
  for (const r of settled) {
    if (r.status === "fulfilled" && Array.isArray(r.value)) {
      out.push(...r.value);
    }
  }
  return out;
}

module.exports = {
  getStreams,
  resolveTmdbInfo
};
