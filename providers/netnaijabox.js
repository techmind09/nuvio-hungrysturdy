const axios = require("axios");
const crypto = require("crypto");

const FIREBASE_RTDB_URL = "https://cloudstreampluginhelper-default-rtdb.firebaseio.com/.json";
const SPORT_API = "https://h5-sport-api.aoneroom.com/wefeed-h5api-bff";
const SPORT_URL = "https://www.sportslive.wine/";

const WEB_DOMAINS = [
  "https://123moviesfree.club",
  "https://movie-box.co",
  "https://movieboxonline.net",
  "https://sflix.film",
  "https://h5-api.aoneroom.com",
  "https://netnaija.film",
  "https://movieboxhd.net"
];

const HOST_POOL = [
  "https://api6.aoneroom.com",
  "https://api5.aoneroom.com",
  "https://api4.aoneroom.com",
  "https://api4sg.aoneroom.com",
  "https://api3.aoneroom.com"
];

const TOKEN_BOOTSTRAP_URL =
  "https://apig.inmoviebox.com/wefeed-mobile-bff/tab/ranking-list?tabId=0&categoryType=4516404531735022304&page=1&perPage=1";

const SECRET_DEFAULT_B64 = "NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw==";
const WEB_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36";

const DEVICE_ID = crypto.randomBytes(16).toString("hex");
const MODERN_USER_AGENT =
  "com.community.mbox.in/50020130 (Linux; U; Android 14; en_IN; Pixel 8; Build/UD1A.230803.041; Cronet/145.0.7582.0)";
const MODERN_CLIENT_INFO = JSON.stringify({
  package_name: "com.community.mbox.in",
  version_name: "4.0.03.0920.03",
  version_code: 50020130,
  os: "android",
  os_version: "14",
  device_id: DEVICE_ID,
  install_store: "official",
  gaid: "1b2212c1-dadf-43c3-a0c8-bd6ce48ae22d",
  brand: "Google",
  model: "Pixel 8",
  system_language: "en",
  net: "NETWORK_WIFI",
  region: "IN",
  timezone: "Asia/Calcutta",
  sp_code: ""
});

const NETNAIJA_CATEGORIES = [
  { key: "live", label: "NetNaija Live Sports", type: "tv", spec: "live|matches" },
  { key: "trending_movies", label: "NetNaija Trending Movies", type: "movie", spec: "r|0|9167640870324258216" },
  { key: "cinema", label: "NetNaija In Cinema", type: "movie", spec: "r|0|5692654647815587592" },
  { key: "bollywood", label: "NetNaija Bollywood", type: "movie", spec: "r|0|414907768299210008" },
  { key: "south_indian", label: "NetNaija South Indian", type: "movie", spec: "r|0|3859721901924910512" },
  { key: "hollywood", label: "NetNaija Hollywood", type: "movie", spec: "r|0|8019599703232971616" },
  { key: "new_release", label: "NetNaija New Release", type: "movie", spec: "r|0|1488104699998914056" },
  { key: "new_punjabi", label: "NetNaija New Punjabi", type: "movie", spec: "r|0|6027735606879570952" },
  { key: "new_bengali", label: "NetNaija New Bengali", type: "movie", spec: "r|0|6144409817256968824" },
  { key: "top_series", label: "NetNaija Top Series", type: "series", spec: "r|5|719331337777440448" },
  { key: "indian_drama", label: "NetNaija Indian Drama", type: "series", spec: "r|5|4903182713986896328" },
  { key: "reality_tv", label: "NetNaija Reality TV", type: "series", spec: "r|5|1255898847918934600" },
  { key: "asian_drama", label: "NetNaija Asian Drama", type: "series", spec: "r|5|1976033493293449744" },
  { key: "western_tv", label: "NetNaija Western TV", type: "series", spec: "r|5|3910636007619709856" },
  { key: "turkish_drama", label: "NetNaija Turkish Drama", type: "series", spec: "r|5|5177200225164885656" },
  { key: "anime", label: "NetNaija Anime", type: "series", spec: "1|1006" },
  { key: "hindi_dub_movies", label: "NetNaija Hindi Dub Movies", type: "movie", spec: "1|1;classify=Hindi dub" },
  { key: "hindi_dub_series", label: "NetNaija Hindi Dub Series", type: "series", spec: "1|2;classify=Hindi dub" }
];

let cachedBearer = "";
let cachedTokenExp = 0;
let cachedFirebase = null;
let firebaseLoadedAt = 0;

function md5(str) {
  return crypto.createHash("md5").update(str).digest("hex");
}

function generateXClientToken(ts = Date.now()) {
  const s = String(ts);
  return `${s},${md5(s.split("").reverse().join(""))}`;
}

function buildCanonicalString(method, accept, contentType, rawUrl, body, ts) {
  try {
    const u = new URL(rawUrl);
    const pathname = u.pathname || "";
    const pairs = [];
    for (const [k, v] of u.searchParams.entries()) {
      pairs.push([k, v]);
    }
    pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const query = pairs.map(([k, v]) => `${k}=${v}`).join("&");
    const canonicalUrl = query ? `${pathname}?${query}` : pathname;
    const bodyBuf = body != null ? Buffer.from(String(body)) : null;
    const bodyHash = bodyBuf ? md5(bodyBuf.subarray(0, 102400)) : "";
    const bodyLen = bodyBuf ? String(bodyBuf.length) : "";
    return `${String(method).toUpperCase()}\n${accept || ""}\n${contentType || ""}\n${bodyLen}\n${ts}\n${bodyHash}\n${canonicalUrl}`;
  } catch {
    return `${String(method).toUpperCase()}\n${accept || ""}\n${contentType || ""}\n\n${ts}\n\n`;
  }
}

function generateXTrSignature(method, accept, contentType, rawUrl, body, ts = Date.now()) {
  const canonical = buildCanonicalString(method, accept, contentType, rawUrl, body, ts);
  const once = Buffer.from(SECRET_DEFAULT_B64, "base64").toString("utf8");
  const keyBuf = Buffer.from(once, "base64");
  const sig = crypto.createHmac("md5", keyBuf).update(canonical).digest("base64");
  return `${ts}|2|${sig}`;
}

function decodeJwtExp(token) {
  try {
    const part = token.split(".")[1];
    if (!part) return 0;
    const norm = part.replace(/-/g, "+").replace(/_/g, "/");
    const pad = norm + "=".repeat((4 - (norm.length % 4)) % 4);
    const json = JSON.parse(Buffer.from(pad, "base64").toString("utf8"));
    return Number(json.exp) || 0;
  } catch {
    return 0;
  }
}

async function fetchAnonymousToken(force = false) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!force && cachedBearer && cachedTokenExp > nowSec + 3600) {
    return cachedBearer;
  }
  try {
    const ts = Date.now();
    const resp = await axios.get(TOKEN_BOOTSTRAP_URL, {
      headers: {
        "user-agent": MODERN_USER_AGENT,
        accept: "application/json",
        "content-type": "application/json",
        "x-client-token": generateXClientToken(ts),
        "x-tr-signature": generateXTrSignature("GET", "application/json", "application/json", TOKEN_BOOTSTRAP_URL, null, ts),
        "x-client-info": MODERN_CLIENT_INFO,
        "x-client-status": "0"
      },
      timeout: 7000
    });
    const xUser = resp.headers?.["x-user"];
    if (xUser) {
      const parsed = typeof xUser === "string" ? JSON.parse(xUser) : xUser;
      if (parsed?.token) {
        cachedBearer = parsed.token;
        cachedTokenExp = decodeJwtExp(parsed.token) || nowSec + 86400;
        return cachedBearer;
      }
    }
  } catch {}
  return cachedBearer || "";
}

async function buildAuthHeaders(method, rawUrl, contentType = "application/json", body = null, forceToken = false) {
  const ts = Date.now();
  const headers = {
    "user-agent": MODERN_USER_AGENT,
    accept: "application/json",
    "content-type": contentType,
    "x-client-token": generateXClientToken(ts),
    "x-tr-signature": generateXTrSignature(method, "application/json", contentType, rawUrl, body, ts),
    "x-client-info": MODERN_CLIENT_INFO,
    "x-client-status": "0"
  };
  const token = await fetchAnonymousToken(forceToken);
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function getFirebaseDomains() {
  const now = Date.now();
  if (cachedFirebase && now - firebaseLoadedAt < 5 * 60 * 1000) {
    return cachedFirebase;
  }
  try {
    const { data } = await axios.get(FIREBASE_RTDB_URL, { timeout: 5000 });
    if (data && typeof data === "object") {
      cachedFirebase = data;
      firebaseLoadedAt = now;
      return data;
    }
  } catch {}
  return cachedFirebase || {};
}

async function getMainApiHost() {
  const fb = await getFirebaseDomains();
  const candidate = fb.netnaijabox || fb.netnaijabox_url || fb.netnaijabox_domain;
  if (typeof candidate === "string" && candidate.includes("netnaija")) {
    return candidate.replace(/\/+$/, "");
  }
  return HOST_POOL[4];
}

function extractPolicyResource(signCookie) {
  if (!signCookie || typeof signCookie !== "string") return null;
  const edgeMatch = signCookie.match(/Edge-Cache-Cookie=urlprefix=([^:;\s]+)/);
  if (edgeMatch?.[1]) {
    try {
      const std = edgeMatch[1].replace(/_/g, "/").replace(/-/g, "+");
      const pad = std + "=".repeat((4 - (std.length % 4)) % 4);
      return Buffer.from(pad, "base64").toString("utf8").replace(/\/+$/, "") + "/index.mpd";
    } catch {}
  }
  const cfMatch = signCookie.match(/CloudFront-Policy=([^;]+)/);
  if (cfMatch?.[1]) {
    const raw = cfMatch[1];
    for (const b64 of [
      raw.replace(/-/g, "+").replace(/~/g, "/").replace(/_/g, "="),
      raw.replace(/-/g, "+").replace(/_/g, "/")
    ]) {
      try {
        const pad = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const decoded = JSON.parse(Buffer.from(pad, "base64").toString("utf8"));
        const res = decoded?.Statement?.[0]?.Resource;
        if (typeof res === "string") {
          const trimmed = res.replace(/[*\/]+$/, "");
          return /\.mpd$/i.test(trimmed) ? trimmed : `${trimmed}/index.mpd`;
        }
      } catch {}
    }
  }
  return null;
}

function parseHighestQuality(resolutions = "") {
  for (const q of ["2160", "1440", "1080", "720", "480", "360", "240"]) {
    if (String(resolutions).includes(q)) return `${q}p`;
  }
  return "HD";
}

async function fetchLiveMatches() {
  try {
    const { data } = await axios.get(`${SPORT_API}/live/match-list-v5`, {
      headers: {
        "User-Agent": WEB_USER_AGENT,
        Accept: "application/json",
        Origin: SPORT_URL.replace(/\/+$/, ""),
        Referer: SPORT_URL,
        "X-Device-Info": "{}"
      },
      timeout: 7000
    });
    const list = data?.data?.list;
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const m of list) {
      const id = m?.id;
      const playPath = m?.playPath;
      if (!id || !playPath || !String(playPath).startsWith("http")) continue;
      const status = String(m?.status || "");
      const statusLive = String(m?.statusLive || "");
      if (status === "MatchEnded" || status === "2" || status === "FT" || statusLive === "3") continue;
      const t1 = m?.team1?.name || "Team 1";
      const t2 = m?.team2?.name || "Team 2";
      const poster = m?.team1?.avatar || m?.team2?.avatar;
      const channels = Array.isArray(m?.playSource)
        ? m.playSource.map((s) => ({ title: s?.title || "Channel", path: s?.path })).filter((s) => s.path)
        : [];
      const payload = encodeURIComponent(
        Buffer.from(JSON.stringify({ id: String(id), title: `${t1} vs ${t2}`, playPath, channels })).toString("base64")
      );
      out.push({
        id: `nnb:live:${payload}`,
        type: "tv",
        name: `LIVE: ${t1} vs ${t2}`,
        poster
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchCategoryMetas(catKey, { search, skip } = {}) {
  const cat = NETNAIJA_CATEGORIES.find((c) => c.key === catKey) || NETNAIJA_CATEGORIES[1];
  const page = Math.floor((Number(skip) || 0) / 20) + 1;

  if (cat.spec.startsWith("live|") && !search) {
    return fetchLiveMatches();
  }

  const host = await getMainApiHost();

  try {
    let items = [];
    if (search && search.trim()) {
      const url = `${host}/wefeed-mobile-bff/subject-api/search/v2`;
      const body = JSON.stringify({ page, perPage: 20, keyword: search.trim(), restrictKid: 1 });
      const headers = await buildAuthHeaders("POST", url, "application/json; charset=utf-8", body);
      const { data } = await axios.post(url, body, { headers, timeout: 7500 });
      const groups = data?.data?.results || [];
      for (const g of groups) {
        if (Array.isArray(g?.subjects)) items.push(...g.subjects);
      }
    } else if (cat.spec.startsWith("r|")) {
      const [, tabId = "0", categoryType = ""] = cat.spec.split("|");
      const url = `${host}/wefeed-mobile-bff/tab/ranking-list?tabId=${tabId}&categoryType=${categoryType}&page=${page}&perPage=20&restrictKid=1`;
      const headers = await buildAuthHeaders("GET", url);
      const { data } = await axios.get(url, { headers, timeout: 7500 });
      items = data?.data?.items || data?.data?.subjects || [];
    } else {
      const [head, filterPart = ""] = cat.spec.split(";");
      const channelId = head.split("|")[1] || "1";
      const filters = { classify: "All", country: "All", year: "All", genre: "All", sort: "ForYou" };
      filterPart.split(";").forEach((kv) => {
        const [k, v] = kv.split("=");
        if (k && v) filters[k] = v;
      });
      const url = `${host}/wefeed-mobile-bff/subject-api/list`;
      const body = JSON.stringify({
        page,
        perPage: 20,
        channelId,
        classify: filters.classify,
        country: filters.country,
        year: filters.year,
        genre: filters.genre,
        sort: filters.sort,
        restrictKid: 1
      });
      const headers = await buildAuthHeaders("POST", url, "application/json; charset=utf-8", body);
      const { data } = await axios.post(url, body, { headers, timeout: 7500 });
      items = data?.data?.subjects || data?.data?.items || [];
    }

    const seen = new Set();
    const out = [];
    for (const item of items) {
      const subjectId = item?.subjectId;
      const rawTitle = item?.title;
      if (!subjectId || !rawTitle) continue;
      const title = String(rawTitle).split("[")[0].trim();
      const itemType = Number(item?.subjectType) === 2 ? "series" : "movie";
      const id = `nnb:${itemType}:${subjectId}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        type: itemType,
        name: title,
        poster: item?.cover?.url,
        imdbRating: item?.imdbRatingValue ? String(item.imdbRatingValue) : undefined
      });
    }
    return out;
  } catch (err) {
    console.error("[NetNaijaBox Catalog]:", err.message);
    return [];
  }
}

async function getNetNaijaMeta(type, rawId) {
  const parts = String(rawId).split(":");
  if (parts[1] === "live" && parts[2]) {
    try {
      const liveData = JSON.parse(Buffer.from(decodeURIComponent(parts[2]), "base64").toString("utf8"));
      return {
        id: rawId,
        type: "tv",
        name: liveData.title || "Live Match",
        description: "Live Sports Stream",
        _livePayload: parts[2]
      };
    } catch {
      return null;
    }
  }

  const subjectId = parts[2];
  if (!subjectId) return null;
  const host = await getMainApiHost();

  try {
    const infoUrl = `${host}/wefeed-mobile-bff/subject-api/get?subjectId=${subjectId}`;
    const infoHeaders = await buildAuthHeaders("GET", infoUrl);
    const { data: infoJson } = await axios.get(infoUrl, { headers: infoHeaders, timeout: 7500 });
    const d = infoJson?.data;
    if (!d) return null;

    const title = String(d.title || "No title").split("[")[0].trim();
    const poster = d?.cover?.url;
    const isSeries = Number(d.subjectType) === 2 || Number(d.subjectType) === 7 || type === "series";
    const year = d.releaseDate ? parseInt(String(d.releaseDate).slice(0, 4), 10) || undefined : undefined;
    const genres = d.genre ? String(d.genre).split(",").map((s) => s.trim()).filter(Boolean) : [];

    let videos;
    if (isSeries) {
      videos = [];
      const ids = [String(subjectId)];
      if (Array.isArray(d.dubs)) {
        for (const dub of d.dubs) {
          if (dub?.subjectId && !ids.includes(String(dub.subjectId))) {
            ids.push(String(dub.subjectId));
          }
        }
      }
      const epSet = new Map();
      for (const sid of ids) {
        try {
          const sUrl = `${host}/wefeed-mobile-bff/subject-api/season-info?subjectId=${sid}`;
          const sHeaders = await buildAuthHeaders("GET", sUrl);
          const { data: sJson } = await axios.get(sUrl, { headers: sHeaders, timeout: 6500 });
          const seasons = sJson?.data?.seasons;
          if (Array.isArray(seasons)) {
            for (const seObj of seasons) {
              const se = Number(seObj?.se) || 1;
              const maxEp = Number(seObj?.maxEp) || 1;
              if (!epSet.has(se)) epSet.set(se, new Set());
              for (let ep = 1; ep <= maxEp; ep++) epSet.get(se).add(ep);
            }
          }
        } catch {}
      }

      for (const [se, eps] of epSet.entries()) {
        for (const ep of Array.from(eps).sort((a, b) => a - b)) {
          videos.push({
            id: `nnb:series:${subjectId}:${se}:${ep}`,
            title: `S${se}E${ep}`,
            season: se,
            episode: ep,
            thumbnail: poster
          });
        }
      }
      if (!videos.length) {
        videos.push({ id: `nnb:series:${subjectId}:1:1`, title: "Episode 1", season: 1, episode: 1, thumbnail: poster });
      }
    }

    return {
      id: rawId,
      type: isSeries ? "series" : "movie",
      name: title,
      poster,
      background: poster,
      description: d.description || "",
      year,
      releaseInfo: year ? String(year) : undefined,
      genres,
      imdbRating: d.imdbRatingValue ? String(d.imdbRatingValue) : undefined,
      videos,
      _movieStreamId: !isSeries ? `nnb:movie:${subjectId}:0:0` : undefined
    };
  } catch (err) {
    console.error("[NetNaijaBox Meta]:", err.message);
    return null;
  }
}

async function resolveNetNaijaStreams(streamIdStr) {
  const parts = String(streamIdStr).split(":");
  if (parts[0] !== "nnb") return [];

  if (parts[1] === "live" && parts[2]) {
    try {
      const liveData = JSON.parse(Buffer.from(decodeURIComponent(parts[2]), "base64").toString("utf8"));
      const streams = [];
      if (liveData.playPath && String(liveData.playPath).startsWith("http")) {
        streams.push({
          provider: "NetNaija-box",
          server: "NetNaija Live • Main",
          quality: "1080p",
          info: liveData.title || "Live Stream",
          url: liveData.playPath,
          headers: { Referer: SPORT_URL, "User-Agent": WEB_USER_AGENT }
        });
      }
      if (Array.isArray(liveData.channels)) {
        liveData.channels.forEach((ch, idx) => {
          let u = ch.path;
          if (String(u).includes("88player.top/m3u8.html")) {
            const m = String(u).match(/[?&]url=([^&]+)/);
            u = m?.[1] ? decodeURIComponent(m[1]) : null;
          }
          if (u && String(u).startsWith("http")) {
            streams.push({
              provider: "NetNaija-box",
              server: `NetNaija Live • ${ch.title || `Channel ${idx + 1}`}`,
              quality: "720p",
              info: ch.title || `Channel ${idx + 1}`,
              url: u,
              headers: {
                Referer: String(ch.path).includes("88player.top") ? "https://play.88player.top/" : SPORT_URL,
                "User-Agent": WEB_USER_AGENT
              }
            });
          }
        });
      }
      return streams;
    } catch {
      return [];
    }
  }

  const originalId = parts[2];
  const season = Number(parts[3]) || 0;
  const episode = Number(parts[4]) || 0;
  if (!originalId) return [];

  const host = await getMainApiHost();
  const streams = [];
  const seen = new Set();

  try {
    const sUrl = `${host}/wefeed-mobile-bff/subject-api/get?subjectId=${originalId}`;
    const sHeaders = await buildAuthHeaders("GET", sUrl);
    const { data: sJson } = await axios.get(sUrl, { headers: sHeaders, timeout: 7000 });
    const d = sJson?.data;

    const targets = [{ sid: String(originalId), lang: "Original", detailUrl: d?.detailUrl || "", detailPath: d?.detailPath || "" }];
    if (Array.isArray(d?.dubs)) {
      for (const dub of d.dubs) {
        if (dub?.subjectId && String(dub.subjectId) !== String(originalId)) {
          targets.push({
            sid: String(dub.subjectId),
            lang: dub.lanName || "Dub",
            detailUrl: dub.detailUrl || "",
            detailPath: dub.detailPath || ""
          });
        }
      }
    }

    for (const t of targets) {
      let pathParam = t.detailPath || "";
      const candDomains = [];
      if (t.detailUrl) {
        try {
          const u = new URL(t.detailUrl);
          candDomains.push(`${u.protocol}//${u.host}`);
          pathParam = u.pathname.replace(/\/+$/, "").split("/").pop() || pathParam;
        } catch {}
      }
      for (const wd of WEB_DOMAINS) {
        if (!candDomains.includes(wd)) candDomains.push(wd);
      }

      let gotWeb = false;
      for (const domain of candDomains) {
        try {
          const playUrl =
            `${domain}/wefeed-h5api-bff/subject/play?subjectId=${t.sid}` +
            `&se=${season}&ep=${episode}&detailPath=${pathParam}` +
            `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;
          const referer = `${domain}/movies/${pathParam}?id=${t.sid}&type=/movie/detail&detailSe=&detailEp=&lang=en`;
          const { data: playJson } = await axios.get(playUrl, {
            headers: {
              "User-Agent": WEB_USER_AGENT,
              Referer: referer,
              Accept: "application/json",
              "x-client-info": '{"timezone":"Asia/Calcutta"}',
              "x-request-lang": "en",
              "x-vip-restrict": "0",
              "x-no-high-risk-restrict": "0",
              ...(cachedBearer ? { Authorization: `Bearer ${cachedBearer}` } : {})
            },
            timeout: 6500
          });
          const wData = playJson?.data;
          if (!wData) continue;

          const groups = [
            { arr: wData.dash, kind: "DASH" },
            { arr: wData.hls, kind: "HLS" },
            { arr: wData.streams, kind: "MP4" }
          ];

          for (const g of groups) {
            if (!Array.isArray(g.arr)) continue;
            for (const item of g.arr) {
              const rawUrl = item?.url;
              if (!rawUrl || !String(rawUrl).startsWith("http")) continue;
              const signCookie = item?.signCookie || "";
              const policyUrl = extractPolicyResource(signCookie);
              const finalUrl = policyUrl || rawUrl;
              if (finalUrl.includes("b164fbfb4347792950bdfbfb563d39d9")) continue;
              if (finalUrl === rawUrl && rawUrl.includes("/other/2026/09/")) continue;
              if (seen.has(finalUrl)) continue;
              seen.add(finalUrl);

              const quality = parseHighestQuality(item?.resolutions);
              const hdrs = {
                Origin: domain,
                Referer: referer,
                "User-Agent": WEB_USER_AGENT,
                Accept: "*/*"
              };
              if (signCookie) {
                hdrs[item?.signHeaderKey || "X-MB-Token"] = signCookie;
                hdrs.Cookie = signCookie;
              }
              streams.push({
                provider: "NetNaija-box",
                server: `NetNaija ${g.kind} • ${t.lang}`,
                quality,
                info: `${t.lang} • ${g.kind}`,
                url: finalUrl,
                headers: hdrs
              });
              gotWeb = true;
            }
          }
          if (gotWeb) break;
        } catch {}
      }

      if (!gotWeb) {
        try {
          const mobUrl = `${host}/wefeed-mobile-bff/subject-api/play-info?subjectId=${t.sid}&se=${season}&ep=${episode}`;
          const mobHeaders = await buildAuthHeaders("GET", mobUrl);
          const { data: mobJson } = await axios.get(mobUrl, { headers: mobHeaders, timeout: 6500 });
          const mStreams = mobJson?.data?.streams;
          if (Array.isArray(mStreams)) {
            for (const st of mStreams) {
              const rawUrl = st?.url;
              if (!rawUrl || !String(rawUrl).startsWith("http")) continue;
              const signCookie = st?.signCookie || "";
              const finalUrl = extractPolicyResource(signCookie) || rawUrl;
              if (finalUrl.includes("b164fbfb4347792950bdfbfb563d39d9")) continue;
              if (finalUrl === rawUrl && rawUrl.includes("/other/2026/09/")) continue;
              if (seen.has(finalUrl)) continue;
              seen.add(finalUrl);

              const hdrs = { Referer: `${host}/`, "User-Agent": MODERN_USER_AGENT };
              if (signCookie) hdrs.Cookie = signCookie;
              streams.push({
                provider: "NetNaija-box",
                server: `NetNaija Mobile • ${t.lang}`,
                quality: parseHighestQuality(st?.resolutions),
                info: `${t.lang} • ${st?.format || "Stream"}`,
                url: finalUrl,
                headers: hdrs
              });
            }
          }
        } catch {}
      }
    }
  } catch (err) {
    console.error("[NetNaijaBox Stream]:", err.message);
  }

  return streams;
}

module.exports = {
  NETNAIJA_CATEGORIES,
  fetchCategoryMetas,
  getNetNaijaMeta,
  resolveNetNaijaStreams
};
