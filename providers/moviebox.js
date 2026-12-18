const axios = require("axios");
const crypto = require("crypto");
const { rankMatches, normalizeQuality, shortLangTag } = require("./titleMatcher");

const HOSTS = [
  "https://api3.aoneroom.com",
  "https://apig.inmoviebox.com",
  "https://apii.inmoviebox.com"
];
const KEYS = [
  "NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw==",
  "WHFuMm5uTzQxL0w5Mm8xaXVYaFNMSFRiWHZZNFo1Wlo2Mm04bVNMQQ=="
];

const deviceId = crypto.randomBytes(8).toString("hex");
let host = HOSTS[0];
let token = "";
let expiresAt = 0;

const md5 = (value) => crypto.createHash("md5").update(value).digest("hex");
const secret = (alt) => Buffer.from(Buffer.from(KEYS[alt ? 1 : 0], "base64").toString(), "base64");
const client = JSON.stringify({
  package_name: "com.community.oneroom",
  version_name: "4.0.04.1112.03",
  version_code: 50020134,
  os: "android",
  os_version: "14",
  device_id: deviceId,
  install_store: "official",
  brand: "Google",
  model: "Pixel 8",
  system_language: "en",
  net: "NETWORK_WIFI",
  region: "IN",
  timezone: "Asia/Calcutta",
  sp_code: ""
});

async function request(base, path, params = {}, body, alt = false) {
  const query = new URLSearchParams(Object.entries(params).sort(([a], [b]) => a.localeCompare(b))).toString();
  const route = path + (query ? `?${query}` : "");
  const timestamp = String(Date.now());
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const contentType = payload === undefined || path.endsWith("visitor-login") ? "application/json" : "application/json; charset=utf-8";
  const canonical = [
    payload === undefined ? "GET" : "POST",
    "application/json",
    contentType,
    payload === undefined ? "" : String(Buffer.byteLength(payload)),
    timestamp,
    payload === undefined ? "" : md5(Buffer.from(payload).subarray(0, 102400)),
    route
  ].join("\n");

  const headers = {
    "User-Agent": "com.community.oneroom/50020134 (Linux; U; Android 14; en_IN; Pixel 8; Build/UD1A.230803.041; Cronet/145.0.7582.0)",
    Accept: "application/json",
    "Content-Type": contentType,
    "x-tr-signature": `${timestamp}|2|${crypto.createHmac("md5", secret(alt)).update(canonical).digest("base64")}`,
    "x-client-token": `${timestamp},${md5(timestamp.split("").reverse().join(""))}`,
    "x-client-info": client,
    "x-client-status": "0",
    "x-play-mode": "2",
    "x-client-build": "1793366173719104383.d7a1fb415ac995ca890664b0f01e4099-1793366048368718383.dbf44f9f0efa9b445e4f194092a71f01"
  };

  if (token && !path.endsWith("visitor-login")) headers.Authorization = `Bearer ${token}`;

  const response = await axios({
    url: base + route,
    method: payload === undefined ? "GET" : "POST",
    data: payload,
    headers,
    timeout: 4200,
    maxRedirects: 0,
    validateStatus: () => true
  });

  if (response.status === 401) return { code: 401 };
  if (response.status < 200 || response.status >= 300) throw new Error(`MovieBox HTTP ${response.status}`);
  return response.data;
}

async function login() {
  if (token && Date.now() < expiresAt) return;
  token = "";
  const failures = [];
  for (const candidate of [host, ...HOSTS.filter((x) => x !== host)]) {
    try {
      const result = await request(candidate, "/wefeed-mobile-bff/user-api/visitor-login", {}, {});
      if (result?.data?.token) {
        token = result.data.token;
        host = candidate;
        expiresAt = Date.now() + 1800000;
        return;
      }
      failures.push(`${new URL(candidate).hostname}: API ${result?.code ?? "no token"}`);
    } catch (error) {
      failures.push(`${new URL(candidate).hostname}: ${error.message}`);
    }
  }
  throw new Error(`MovieBox visitor login failed (${failures.join(", ")})`);
}

async function call(path, params = {}, body, alt = false) {
  await login();
  let result = await request(host, path, params, body, alt);
  if (result?.code === 401) {
    expiresAt = 0;
    await login();
    result = await request(host, path, params, body, alt);
  }
  if (result?.code !== 0) throw new Error(`MovieBox API code ${result?.code}`);
  return result.data || {};
}

function policyUrl(cookie) {
  const edge = /Edge-Cache-Cookie=urlprefix=([^:;\s]+)/.exec(cookie || "");
  if (edge) {
    try {
      return Buffer.from(edge[1], "base64url").toString().replace(/\/$/, "") + "/index.mpd";
    } catch (_) {}
  }
  return null;
}

async function getStreams({ type, title, altTitles = [], year, season, episode }) {
  if (!title) return [];
  try {
    const data = await call("/wefeed-mobile-bff/subject-api/search/v2", {}, {
      page: 1,
      perPage: 20,
      keyword: title,
      restrictKid: 1
    });

    const results = Array.isArray(data.results) ? data.results : [];
    const candidates = [
      ...(Array.isArray(data.subjects) ? data.subjects : []),
      ...results.flatMap((x) => (Array.isArray(x.subjects) ? x.subjects : [])),
      ...results
    ];

    const wantedType = type === "series" ? 2 : 1;
    const seenSubj = new Set();
    const mapped = [];
    for (const x of candidates) {
      const sid = String(x?.subjectId || x?.id || "");
      const candTitle = x?.title || x?.name || "";
      if (!sid || !candTitle || seenSubj.has(sid)) continue;
      if (Number(x.subjectType || wantedType) !== wantedType) continue;
      seenSubj.add(sid);
      mapped.push({
        ...x,
        id: sid,
        title: String(candTitle).split("[")[0].trim(),
        type: wantedType === 2 ? "series" : "movie",
        year: Number(String(x.releaseDate || "").slice(0, 4)) || 0
      });
    }

    const ranked = rankMatches(mapped, title, (x) => x.title, { year, type, season, altTitles }, 45, 3);
    if (!ranked.length) return [];

    const streams = [];
    const seenUrl = new Set();

    await Promise.all(
      ranked.map(async ({ item: subject, score, matchedTitle }) => {
        const id = subject.id;
        const params = {
          subjectId: id,
          se: String(type === "series" ? season || 1 : 0),
          ep: String(type === "series" ? episode || 1 : 0)
        };

        for (const endpoint of ["play-info/v2", "play-info"]) {
          let info;
          try {
            info = await call(`/wefeed-mobile-bff/subject-api/${endpoint}`, params, undefined, endpoint.endsWith("/v2"));
          } catch (_) {
            continue;
          }

          for (const stream of Array.isArray(info.streams) ? info.streams : []) {
            const rawUrl = stream.url || "";
            const url = policyUrl(stream.signCookie) || rawUrl;
            if (!/^https?:\/\//.test(url)) continue;
            if (url.includes("b164fbfb4347792950bdfbfb563d39d9")) continue;
            if (url === rawUrl && rawUrl.includes("/other/2026/09/")) continue;
            if (seenUrl.has(url)) continue;
            seenUrl.add(url);

            const langTag = shortLangTag(stream.lanName || "");
            const headers = { ...(stream.headers || {}) };
            if (stream.signCookie) headers.Cookie = stream.signCookie;
            streams.push({
              provider: "MovieBox",
              server: `🎬 MovieBox${langTag ? ` • ${langTag}` : ` • ${stream.codecName || stream.format || "Direct"}`}`,
              quality: normalizeQuality(stream.resolutions || stream.resolution),
              lang: stream.lanName || "Original",
              info: `${matchedTitle}${stream.format ? ` • ${stream.format}` : ""}`,
              url,
              headers,
              matchScore: score,
              matchedTitle
            });
          }
          if (streams.length) break;
        }
      })
    );

    return streams;
  } catch (error) {
    console.warn("[MovieBox]", error.message);
    return [];
  }
}

module.exports = { getStreams };

