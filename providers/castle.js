const axios = require("axios");
const crypto = require("crypto");
const { pickBestMatch, shortLangTag } = require("./titleMatcher");

const BASES = ["https://api.hlowb.com", "https://api.fstcy.com"];
const PKG = "com.external.castle";
const CHANNEL = "IndiaA";
const APK_SIGN_KEY = "ED0955EB04E67A1D9F3305B95454FED485261475";
const PEPPER = "T!BgJB";
const UA = "okhttp/4.9.3";

let keyCache = { base: BASES[0], secKey: "", exp: 0 };

function baseHeaders(base) {
  return {
    "User-Agent": UA,
    Accept: "application/json",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: `${base}/`
  };
}

function decryptCastle(blobB64, secKeyB64) {
  try {
    const raw = Buffer.concat([Buffer.from(secKeyB64, "base64"), Buffer.from(PEPPER, "ascii")]);
    const aesBytes = Buffer.alloc(16, 0);
    raw.copy(aesBytes, 0, 0, Math.min(raw.length, 16));
    const decipher = crypto.createDecipheriv("aes-128-cbc", aesBytes, aesBytes);
    decipher.setAutoPadding(true);
    const decrypted = Buffer.concat([decipher.update(Buffer.from(String(blobB64).trim(), "base64")), decipher.final()]).toString("utf8");
    const outer = JSON.parse(decrypted);
    return outer?.data || outer;
  } catch {
    return null;
  }
}

function unwrapCastle(raw, secKeyB64) {
  let blob = typeof raw === "string" ? raw.trim() : "";
  if (typeof raw === "object" && raw !== null) {
    if (typeof raw.data === "string" && raw.data) blob = raw.data;
    else return raw.data || raw;
  } else if (blob.startsWith("{")) {
    try {
      const obj = JSON.parse(blob);
      if (typeof obj?.data === "string" && obj.data) blob = obj.data;
      else if (obj?.data && typeof obj.data === "object") return obj.data;
    } catch {}
  }
  return blob ? decryptCastle(blob, secKeyB64) : null;
}

async function getSecurityKey() {
  if (keyCache.secKey && Date.now() < keyCache.exp) return keyCache;
  try {
    const found = await Promise.any(
      BASES.map(async (b) => {
        const url = `${b}/v0.1/system/getSecurityKey/1?channel=${CHANNEL}&clientType=1&lang=en-US`;
        const { data } = await axios.get(url, { timeout: 3000, headers: baseHeaders(b) });
        const k = typeof data?.data === "string" ? data.data.trim() : "";
        if ((data?.code === 200 || data?.code === undefined) && k) return { base: b, secKey: k };
        throw new Error("No security key");
      })
    );
    keyCache = { ...found, exp: Date.now() + 30 * 60 * 1000 };
    return keyCache;
  } catch {
    return null;
  }
}

function extractQualityFromPath(path = "") {
  if (/[/_]2k(?:ts)?$/i.test(path)) return 1440;
  const m1 = path.match(/\/(\d{3,4})(?:ts)?$/);
  if (m1?.[1]) return parseInt(m1[1], 10);
  const m2 = path.match(/_(\d{3,4})(?:ts)?$/);
  if (m2?.[1]) return parseInt(m2[1], 10);
  return 720;
}

function buildDirectHlsCandidates(rawUrl = "") {
  const stripped = String(rawUrl).split("?")[0].replace(/^(https?:\/\/)img1\./, "$1img.");
  const baseDir = stripped.slice(0, stripped.lastIndexOf("/"));
  const map = new Map();
  map.set(`${baseDir}/index.m3u8`, extractQualityFromPath(baseDir));

  const mHls = baseDir.match(/^(.*\/(?:hls|hls_mps)\/[^/]+)\/\d+$/);
  if (mHls?.[1]) {
    for (const q of [1440, 1080, 720, 480]) map.set(`${mHls[1]}/${q}/index.m3u8`, q);
  }
  const mLang = baseDir.match(/^(.*\/)([A-Za-z]+)_(?:\d+|2k)(?:ts)?$/i);
  if (mLang?.[1] && mLang?.[2]) {
    const p = mLang[1];
    const l = mLang[2];
    map.set(`${p}${l}_1440/index.m3u8`, 1440);
    map.set(`${p}${l}_1440ts/index.m3u8`, 1440);
    map.set(`${p}${l}_2k/index.m3u8`, 1440);
    map.set(`${p}${l}_1080/index.m3u8`, 1080);
    map.set(`${p}${l}_1080ts/index.m3u8`, 1080);
    map.set(`${p}${l}_720ts/index.m3u8`, 720);
    map.set(`${p}${l}_480ts/index.m3u8`, 480);
  }
  return [...map.entries()].map(([url, q]) => ({ url, q }));
}

function buildFallbackHlsCandidates(title, publishTimeMs, languageName) {
  if (!title || !publishTimeMs || publishTimeMs <= 0) return [];
  const d = new Date(Number(publishTimeMs));
  const ym = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const slug = String(title).split(":")[0].trim().replace(/\s+/g, "%20");
  if (!slug) return [];
  const shortRaw = String(languageName || "Hin").trim().slice(0, 3);
  const shortLang = shortRaw ? shortRaw[0].toUpperCase() + shortRaw.slice(1) : "Hin";
  const out = [];
  for (const host of ["img.hlowxn.com", "img.fcxmb.com"]) {
    const b = `https://${host}/myhls/${ym}/${slug}/${shortLang}`;
    out.push({ url: `${b}_1440/index.m3u8`, q: 1440 });
    out.push({ url: `${b}_2k/index.m3u8`, q: 1440 });
    out.push({ url: `${b}_1080/index.m3u8`, q: 1080 });
    out.push({ url: `${b}_720ts/index.m3u8`, q: 720 });
    out.push({ url: `${b}_480ts/index.m3u8`, q: 480 });
  }
  return out;
}

async function isM3u8Playable(url) {
  try {
    const res = await axios.get(url, { timeout: 2200, headers: { Range: "bytes=0-80" }, validateStatus: () => true });
    return (res.status === 200 || res.status === 206) && String(res.data || "").includes("#EXTM3U");
  } catch {
    return false;
  }
}

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  const auth = await getSecurityKey();
  if (!auth) return [];
  const { base, secKey } = auth;
  const headers = baseHeaders(base);

  const castleGet = async (url) => {
    try {
      const { data } = await axios.get(url, { timeout: 3500, headers });
      return unwrapCastle(data, secKey);
    } catch { return null; }
  };
  const castlePost = async (url, bodyObj) => {
    try {
      const { data } = await axios.post(url, bodyObj, { timeout: 3500, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
      return unwrapCastle(data, secKey);
    } catch { return null; }
  };

  try {
    const searchUrl = `${base}/film-api/v1.1.0/movie/searchByKeyword?channel=${CHANNEL}&clientType=1&keyword=${encodeURIComponent(title)}&lang=en-US&mode=1&packageName=${PKG}&page=1&size=30`;
    const searchData = await castleGet(searchUrl);
    const rows = Array.isArray(searchData?.rows) ? searchData.rows : [];
    if (!rows.length) return [];

    const mapped = rows.map((r) => ({
      ...r,
      type: [1, 3, 5].includes(Number(r.movieType)) ? "series" : "movie",
      year: Number(String(r.year || r.publishYear || "").slice(0, 4)) || 0
    }));

    const picked = pickBestMatch(mapped, title, (r) => r.title || "", { year, type, season, altTitles }, 42);
    if (!picked) return [];

    let seriesId = String(picked.item.id || picked.item.redirectId || "");
    if (!seriesId) return [];

    let detail = await castleGet(`${base}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=1&lang=en-US&movieId=${seriesId}&packageName=${PKG}`);
    if (!detail) return [];

    if (type === "series" && Array.isArray(detail.seasons) && detail.seasons.length > 1) {
      const sObj = detail.seasons.find((s) => Number(s.number) === Number(season));
      if (sObj?.movieId) {
        seriesId = String(sObj.movieId);
        detail = (await castleGet(`${base}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=1&lang=en-US&movieId=${seriesId}&packageName=${PKG}`)) || detail;
      }
    }

    const episodes = Array.isArray(detail.episodes) ? detail.episodes : [];
    if (!episodes.length) return [];
    const epObj = type === "series"
      ? episodes.find((e) => Number(e.number) === Number(episode)) || episodes[Number(episode) - 1]
      : episodes[0];
    const episodeId = String(epObj?.id || "");
    if (!episodeId) return [];

    const rawTracks = Array.isArray(epObj.tracks) ? epObj.tracks : [];
    const tracks = rawTracks.map((t) => ({
      languageId: t.languageId !== undefined && t.languageId !== null ? String(t.languageId) : null,
      languageName: String(t.languageName || "").trim() || null,
      label: String(t.languageName || t.abbreviate || "Audio").trim(),
      separate: Boolean(t.existIndividualVideo)
    }));

    const videoEndpoint = `${base}/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=${PKG}&channel=${CHANNEL}&lang=en-US`;
    const emittedUrls = new Set();
    const results = [];

    const targetTracks = !tracks.length
      ? [{ languageId: null, languageName: null, label: "Original" }]
      : tracks.some((t) => t.separate)
        ? tracks.slice(0, 4)
        : [{ languageId: tracks[0].languageId, languageName: tracks[0].languageName, label: [...new Set(tracks.map((t) => t.label))].join(", ") || "Multi" }, ...tracks.slice(1, 3)];

    await Promise.all(
      targetTracks.map(async (tr) => {
        const streams = (await Promise.all([4, 3, 2, 1].map((res) => {
          const payload = {
            mode: "1",
            appMarket: "GuanWang",
            clientType: "1",
            woolUser: "false",
            apkSignKey: APK_SIGN_KEY,
            androidVersion: "13",
            ...(tr.languageId ? { languageId: tr.languageId } : {}),
            movieId: seriesId,
            episodeId,
            isNewUser: "true",
            resolution: String(res),
            packageName: PKG
          };
          return castlePost(videoEndpoint, payload);
        }))).filter(Boolean);

        if (!streams.length) return;

        const candMap = new Map();
        for (const st of streams) {
          const vUrl = st.videoUrl || st.url || "";
          if (!vUrl) continue;
          for (const c of buildDirectHlsCandidates(vUrl)) {
            if (c.q <= 1440 && !candMap.has(c.url)) candMap.set(c.url, c.q);
          }
        }

        const workingByQ = new Map();
        const checks = await Promise.all([...candMap.entries()].slice(0, 6).map(async ([u, q]) => ((await isM3u8Playable(u)) ? { u, q } : null)));
        for (const c of checks) {
          if (c && !workingByQ.has(c.q)) workingByQ.set(c.q, c.u);
        }

        if (!workingByQ.size) {
          const fallbacks = buildFallbackHlsCandidates(detail.title || title, detail.publishTime, tr.languageName);
          const fChecks = await Promise.all(fallbacks.slice(0, 4).map(async (c) => ((await isM3u8Playable(c.url)) ? c : null)));
          for (const c of fChecks) {
            if (c && !workingByQ.has(c.q)) workingByQ.set(c.q, c.url);
          }
        }

        if (workingByQ.size) {
          for (const [q, u] of [...workingByQ.entries()].sort((a, b) => b[0] - a[0])) {
            if (emittedUrls.has(u)) continue;
            emittedUrls.add(u);
            const qLabel = q === 1440 ? "2K (1440p)" : `${q}p`;
            results.push({
              provider: "Castle",
              server: `🏰 Castle • ${shortLangTag(tr.label) || tr.label}`,
              quality: qLabel,
              lang: tr.label,
              info: `${tr.label} • HLS`,
              url: u,
              headers: { Referer: `${base}/`, "User-Agent": UA },
              matchScore: picked.score,
              matchedTitle: picked.matchedTitle
            });
          }
        } else {
          const fb = streams.find((s) => (s.videoUrl || s.url) && !s.permissionDenied);
          const vUrl = fb?.videoUrl || fb?.url || "";
          if (vUrl && !emittedUrls.has(vUrl)) {
            emittedUrls.add(vUrl);
            results.push({
              provider: "Castle",
              server: `🏰 Castle • ${shortLangTag(tr.label) || tr.label}`,
              quality: "HD",
              lang: tr.label,
              info: `${tr.label} • HLS`,
              url: vUrl,
              headers: { Referer: `${base}/`, "User-Agent": UA },
              matchScore: picked.score,
              matchedTitle: picked.matchedTitle
            });
          }
        }
      })
    );

    return results;
  } catch {
    return [];
  }
}

module.exports = { getStreams };
