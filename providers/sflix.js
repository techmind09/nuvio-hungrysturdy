const axios = require("axios");
const cheerio = require("cheerio");

const WEB_DOMAINS = [
  "https://sflix.film",
  "https://h5-api.aoneroom.com"
];

const PLAYER_URL = "https://mzfi.me";
const WEB_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const SFLIX_CATEGORIES = {
  featured: { label: "Sflix Featured", path: "/", type: "movie" },
  upcoming: { label: "Sflix Coming Soon", path: "/upcoming", type: "movie" },
  trending: { label: "Sflix Trending Now", path: "/ranking-list?id=5514044369772445984&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  cinema: { label: "Sflix Cinema", path: "/ranking-list?id=5692654647815587592&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  popular_movies: { label: "Sflix Popular Movies", path: "/ranking-list?id=6843072545655603600&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  action_thriller: { label: "Sflix Action & Thriller", path: "/ranking-list?id=4516404531735022304&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  hollywood: { label: "Sflix Hollywood", path: "/ranking-list?id=8019599703232971616&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  bollywood: { label: "Sflix Bollywood", path: "/ranking-list?id=414907768299210008&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  south_indian: { label: "Sflix South Indian", path: "/ranking-list?id=3859721901924910512&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  punjabi: { label: "Sflix Trending Punjabi", path: "/ranking-list?id=2602566563471442096&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  top_series: { label: "Sflix Top Series", path: "/ranking-list?id=1067246098818943288&page_from=more_SUBJECTS_MOVIE", type: "series" },
  indian_drama: { label: "Sflix Indian Drama", path: "/ranking-list?id=4903182713986896328&page_from=more_SUBJECTS_MOVIE", type: "series" },
  short_tv: { label: "Sflix Hot Short TV", path: "/ranking-list?id=537172945375056936&page_from=more_SUBJECTS_MOVIE", type: "series" },
  kdrama: { label: "Sflix K-Drama", path: "/ranking-list?id=4380734070238626200&page_from=more_SUBJECTS_MOVIE", type: "series" },
  cdrama: { label: "Sflix C-Drama", path: "/ranking-list?id=8624142774394406504&page_from=more_SUBJECTS_MOVIE", type: "series" },
  anime: { label: "Sflix Top Anime", path: "/ranking-list?id=8434602210994128512&page_from=more_SUBJECTS_MOVIE", type: "series" },
  turkish_drama: { label: "Sflix Turkish Drama", path: "/ranking-list?id=5177200225164885656&page_from=more_SUBJECTS_MOVIE", type: "series" },
  western_tv: { label: "Sflix Western TV", path: "/ranking-list?id=1440506765396822800&page_from=more_SUBJECTS_MOVIE", type: "series" }
};

function getHtmlHeaders(referer = "https://sflix.film/") {
  return {
    "User-Agent": WEB_USER_AGENT,
    Referer: referer,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
  };
}

function normalizePoster(raw, base = "https://sflix.film") {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("data:")) return undefined;
  const clean = trimmed.split("?x-oss-process=")[0].split("?")[0];
  if (clean.startsWith("//")) return `https:${clean}`;
  if (clean.startsWith("/")) return `${base}${clean}`;
  return clean.startsWith("http") ? clean : undefined;
}

function parseNuxtArray(html) {
  const $ = cheerio.load(html);
  const raw = $("script#__NUXT_DATA__").html();
  if (!raw) return null;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : null;
  } catch {
    return null;
  }
}

function resolveNuxtVal(arr, idx) {
  if (typeof idx !== "number" || idx < 0 || idx >= arr.length) return undefined;
  return arr[idx];
}

function extractNuxtItems(arr, fallbackType = "movie", base = "https://sflix.film") {
  const posterMap = new Map();
  const items = [];
  const seen = new Set();

  for (const obj of arr) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;

    if ("detailPath" in obj && "cover" in obj) {
      const path = resolveNuxtVal(arr, obj.detailPath);
      const coverObj = resolveNuxtVal(arr, obj.cover);
      const coverUrl = coverObj && typeof coverObj === "object" ? resolveNuxtVal(arr, coverObj.url) : null;
      const norm = normalizePoster(coverUrl, base);
      if (typeof path === "string" && path && norm) posterMap.set(path, norm);
    }

    if ("title" in obj && "detailPath" in obj) {
      const title = resolveNuxtVal(arr, obj.title);
      const detailPath = resolveNuxtVal(arr, obj.detailPath);
      if (typeof title !== "string" || typeof detailPath !== "string") continue;
      if (!title.trim() || !detailPath.trim() || title.includes("{movietitle}")) continue;

      const subjectId = typeof obj.subjectId === "number" ? String(resolveNuxtVal(arr, obj.subjectId) || "") : "";
      const subjectType = typeof obj.subjectType === "number" ? resolveNuxtVal(arr, obj.subjectType) : null;
      const itemType = subjectType === 2 ? "series" : subjectType === 1 ? "movie" : fallbackType;

      let poster = posterMap.get(detailPath);
      if (!poster && typeof obj.cover === "number") {
        const coverObj = resolveNuxtVal(arr, obj.cover);
        if (coverObj && typeof coverObj === "object") {
          poster = normalizePoster(resolveNuxtVal(arr, coverObj.url), base);
        }
      }

      const id = subjectId ? `sflix:${itemType}:${subjectId}:${detailPath}` : `sflix:${itemType}:0:${detailPath}`;
      if (!seen.has(id)) {
        seen.add(id);
        items.push({ id, type: itemType, name: title.trim(), poster });
      }
    }
  }
  return items;
}

async function fetchWithDomainFallback(path) {
  try {
    return await Promise.any(
      ["https://sflix.film"].map(async (domain) => {
        const url = `${domain}${path}`;
        const { data } = await axios.get(url, { headers: getHtmlHeaders(`${domain}/`), timeout: 3800 });
        if (typeof data === "string" && /__NUXT_DATA__|\/detail\/|content-title/i.test(data)) return { html: data, domain };
        throw new Error("Empty HTML");
      })
    );
  } catch {
    return null;
  }
}

const rankingPages = new Map();
async function rankingPage(id, page) {
  const key = `${id}:${page}`;
  const cached = rankingPages.get(key);
  if (cached && cached.expires > Date.now()) return cached.promise;
  if (rankingPages.size >= 400) rankingPages.delete(rankingPages.keys().next().value);
  const promise = axios.get("https://h5-api.aoneroom.com/wefeed-h5api-bff/ranking-list/content", {
    params: { id, page, perPage: 20 },
    headers: { "User-Agent": WEB_USER_AGENT, Referer: "https://sflix.film/",
      Accept: "application/json", "x-request-lang": "en" },
    timeout: 6000
  }).then(({ data }) => {
    const result = data?.data;
    if (!Array.isArray(result?.subjectList)) throw new Error("Invalid ranking response");
    return result;
  }).catch(error => { rankingPages.delete(key); throw error; });
  rankingPages.set(key, { promise, expires: Date.now() + 900000 });
  return promise;
}

async function rankingMetas(cat, skip) {
  const id = new URL(cat.path, "https://sflix.film").searchParams.get("id");
  const offset = Math.min(1999, Math.max(0, Math.floor(Number(skip) || 0)));
  // Sflix filters unavailable titles from each upstream page. Collect enough
  // unique matching titles to fill the client's 20-item page.
  const result = [], seen = new Set();
  let page = 1, more = true;
  while (more && result.length < offset + 20 && page <= 100) {
    const batch = await Promise.allSettled([rankingPage(id, page), rankingPage(id, page + 1)]);
    for (const entry of batch) {
      if (!more) break;
      if (entry.status !== "fulfilled") { more = false; break; }
      const data = entry.value;
      for (const item of data.subjectList) {
        const type = Number(item.subjectType) === 2 ? "series" : "movie";
        if (type !== cat.type || !item.subjectId || !item.detailPath || !item.title) continue;
        const sid = `sflix:${type}:${item.subjectId}:${item.detailPath}`;
        if (seen.has(sid)) continue;
        seen.add(sid);
        result.push({ id: sid, type, name: item.title.trim(),
          poster: normalizePoster(item.cover?.url) });
      }
      more = Boolean(data.pager?.hasMore);
    }
    page += 2;
  }
  return result.slice(offset, offset + 20);
}

async function fetchCategoryMetas(categoryKey, { search, skip } = {}) {
  const cat = SFLIX_CATEGORIES[categoryKey] || SFLIX_CATEGORIES.featured;
  if (!search && cat.path.startsWith("/ranking-list?")) {
    return rankingMetas(cat, skip);
  }
  const page = Math.floor((Number(skip) || 0) / 20) + 1;

  const relPath = search && search.trim()
    ? `/search-result?keyword=${encodeURIComponent(search.trim())}${page > 1 ? `&page=${page}` : ""}`
    : `${cat.path}${page > 1 ? `${cat.path.includes("?") ? "&" : "?"}page=${page}` : ""}`;

  const res = await fetchWithDomainFallback(relPath);
  if (!res) return [];

  const arr = parseNuxtArray(res.html);
  if (arr) {
    const nuxtItems = extractNuxtItems(arr, cat.type, res.domain);
    if (nuxtItems.length > 0) return nuxtItems;
  }

  const $ = cheerio.load(res.html);
  const domItems = [];
  const seen = new Set();

  $("a.video-item, a[href*='/detail/']").each((_, el) => {
    const href = $(el).attr("href") || "";
    if (!href.includes("/detail/")) return;
    const detailPath = href.split("/detail/")[1].split("?")[0];
    const idMatch = href.match(/[?&]id=(\d+)/);
    const subjectId = idMatch ? idMatch[1] : "0";
    const title =
      $(el).find("h3.text, .video-name h3, .video-name, h3").first().text().trim() ||
      ($(el).attr("title") || "").replace(/^go to\s+/i, "").replace(/\s+detail page$/i, "").trim();

    if (!title || !detailPath) return;
    const poster = normalizePoster(
      $(el).find("img.banner, .video-item-cover img, img").first().attr("data-src") ||
      $(el).find("img.banner, .video-item-cover img, img").first().attr("src"),
      res.domain
    );

    const id = `sflix:${cat.type}:${subjectId}:${detailPath}`;
    if (!seen.has(id)) {
      seen.add(id);
      domItems.push({ id, type: cat.type, name: title, poster });
    }
  });

  return domItems;
}

async function getSflixMeta(type, rawId) {
  const parts = String(rawId).split(":");
  const detailPath = parts[3] || "";
  const urlId = parts[2] || "";
  if (!detailPath) return null;

  const relPath = `/detail/${detailPath}${urlId && urlId !== "0" ? `?id=${urlId}` : ""}`;
  const res = await fetchWithDomainFallback(relPath);
  if (!res) return null;

  const $ = cheerio.load(res.html);
  const arr = parseNuxtArray(res.html);

  let title = $("h1.content-title, h2.title").first().text().trim();
  let poster =
    normalizePoster($("div.info-image img").first().attr("data-src") || $("div.info-image img").first().attr("src"), res.domain) ||
    normalizePoster($("meta[property='og:image']").attr("content"), res.domain);
  let description = $("p.content-desc").first().text().trim() || $("meta[property='og:description']").attr("content") || "";
  let subjectId = urlId;
  let subjectType = type === "series" ? 2 : 1;
  let year;
  let genres = [];
  const dubs = [];
  const videos = [];

  if (arr) {
    let rootObj = null;
    for (const obj of arr) {
      if (obj && typeof obj === "object" && !Array.isArray(obj) && "subject" in obj && "resource" in obj) {
        rootObj = obj;
        break;
      }
    }

    const subj = rootObj && typeof rootObj.subject === "number" ? resolveNuxtVal(arr, rootObj.subject) : null;
    if (subj && typeof subj === "object") {
      if (typeof subj.subjectId === "number") subjectId = String(resolveNuxtVal(arr, subj.subjectId) || subjectId);
      if (typeof subj.subjectType === "number") subjectType = Number(resolveNuxtVal(arr, subj.subjectType) || subjectType);
      if (typeof subj.title === "number") {
        const t = resolveNuxtVal(arr, subj.title);
        if (typeof t === "string" && t.trim() && !t.includes("{movietitle}")) title = t.trim();
      }
      if (typeof subj.description === "number") {
        const d = resolveNuxtVal(arr, subj.description);
        if (typeof d === "string" && d.trim()) description = d.trim();
      }
      if (typeof subj.genre === "number") {
        const g = resolveNuxtVal(arr, subj.genre);
        if (typeof g === "string" && g.trim()) genres = g.split(",").map((s) => s.trim()).filter(Boolean);
      }
      if (typeof subj.releaseDate === "number") {
        const rd = String(resolveNuxtVal(arr, subj.releaseDate) || "");
        const y = parseInt(rd.slice(0, 4), 10);
        if (!Number.isNaN(y)) year = y;
      }
      if (typeof subj.cover === "number") {
        const cov = resolveNuxtVal(arr, subj.cover);
        if (cov && typeof cov === "object") poster = normalizePoster(resolveNuxtVal(arr, cov.url), res.domain) || poster;
      }
      if (typeof subj.dubs === "number") {
        const dubIndices = resolveNuxtVal(arr, subj.dubs);
        if (Array.isArray(dubIndices)) {
          dubIndices.forEach((dIdx, idx) => {
            const dObj = resolveNuxtVal(arr, dIdx);
            if (!dObj || typeof dObj !== "object") return;
            const dId = typeof dObj.subjectId === "number" ? String(resolveNuxtVal(arr, dObj.subjectId) || "") : "";
            const dLan = typeof dObj.lanName === "number" ? String(resolveNuxtVal(arr, dObj.lanName) || `Server ${idx + 1}`) : `Server ${idx + 1}`;
            const dPath = typeof dObj.detailPath === "number" ? String(resolveNuxtVal(arr, dObj.detailPath) || detailPath) : detailPath;
            if (dId) dubs.push({ name: dLan, id: dId, path: dPath });
          });
        }
      }
    }

    const resObj = rootObj && typeof rootObj.resource === "number" ? resolveNuxtVal(arr, rootObj.resource) : null;
    const seasonsArr = resObj && typeof resObj.seasons === "number" ? resolveNuxtVal(arr, resObj.seasons) : null;

    if (Array.isArray(seasonsArr)) {
      seasonsArr.forEach((sIdx, sPos) => {
        const seObj = resolveNuxtVal(arr, sIdx);
        if (!seObj || typeof seObj !== "object") return;
        const seasonNum = Math.max(1, Number(typeof seObj.se === "number" ? resolveNuxtVal(arr, seObj.se) : sPos + 1) || 1);
        const maxEp = Math.max(1, Number(typeof seObj.maxEp === "number" ? resolveNuxtVal(arr, seObj.maxEp) : 1) || 1);
        if (subjectType === 2 || maxEp > 1 || seasonsArr.length > 1) {
          for (let ep = 1; ep <= maxEp; ep++) {
            videos.push({ id: `sflix:series:${subjectId}:${detailPath}:${seasonNum}:${ep}`, title: `Episode ${ep}`, season: seasonNum, episode: ep });
          }
        }
      });
    }
  }

  if (!title) return null;

  const isSeries = subjectType === 2 || videos.length > 0;
  const dubParam = encodeURIComponent(Buffer.from(JSON.stringify(dubs)).toString("base64"));

  return {
    id: rawId,
    type: isSeries ? "series" : "movie",
    name: title,
    poster,
    background: poster,
    description,
    year,
    releaseInfo: year ? String(year) : undefined,
    genres,
    videos: isSeries
      ? (videos.length
          ? videos.map((v) => ({ ...v, id: `${v.id}:${dubParam}` }))
          : [{ id: `sflix:series:${subjectId}:${detailPath}:1:1:${dubParam}`, title: "Episode 1", season: 1, episode: 1 }])
      : undefined,
    _movieStreamId: !isSeries ? `sflix:movie:${subjectId}:${detailPath}:0:0:${dubParam}` : undefined
  };
}

async function resolveFromSflixId(sflixStreamId) {
  const parts = String(sflixStreamId).split(":");
  if (parts[0] !== "sflix") return [];

  const defaultId = parts[2] || "";
  const defaultPath = parts[3] || "";
  const season = Number(parts[4]) || 0;
  const episode = Number(parts[5]) || 0;
  let dubs = [];

  if (parts[6]) {
    try {
      dubs = JSON.parse(Buffer.from(decodeURIComponent(parts[6]), "base64").toString("utf8"));
    } catch {
      dubs = [];
    }
  }

  const servers = [];
  if (defaultId && defaultId !== "0") servers.push({ label: "Original", id: defaultId, path: defaultPath });
  if (Array.isArray(dubs)) {
    for (const d of dubs) {
      if (d?.id && !servers.some((s) => s.id === d.id)) {
        servers.push({ label: d.name || "Dub", id: d.id, path: d.path || defaultPath });
      }
    }
  }

  const streams = [];
  const seenUrls = new Set();

  await Promise.all(
    servers.map(async (srv) => {
      for (const domain of WEB_DOMAINS) {
        try {
          const playUrl =
            `${domain}/wefeed-h5api-bff/subject/play?subjectId=${srv.id}` +
            `&se=${season}&ep=${episode}&detailPath=${srv.path}` +
            `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;

          const referer = `${PLAYER_URL}/spa/videoPlayPage/movies/${srv.path}?id=${srv.id}&type=/movie/detail&lang=en`;
          const { data: json } = await axios.get(playUrl, {
            headers: {
              "User-Agent": WEB_USER_AGENT,
              Referer: referer,
              Origin: PLAYER_URL,
              Accept: "application/json",
              "x-client-info": '{"timezone":"Asia/Calcutta"}',
              "x-request-lang": "en",
              "x-vip-restrict": "0",
              "x-no-high-risk-restrict": "0"
            },
            timeout: 4500
          });

          const dataNode = json?.data;
          if (!dataNode) continue;

          let added = false;
          for (const b of [
            { arr: dataNode.dash, kind: "DASH" },
            { arr: dataNode.hls, kind: "HLS" },
            { arr: dataNode.streams, kind: "MP4" }
          ]) {
            if (!Array.isArray(b.arr)) continue;
            for (const item of b.arr) {
              const url = item?.url;
              if (!url || typeof url !== "string" || !url.startsWith("http")) continue;
              if (seenUrls.has(url)) continue;
              seenUrls.add(url);

              const resList = String(item.resolutions || "")
                .split(",")
                .map((n) => parseInt(n.trim(), 10))
                .filter((n) => !Number.isNaN(n));
              const maxRes = resList.length ? Math.max(...resList) : 720;
              const quality = b.kind === "DASH" && resList.length > 1 ? "1080p/720p Auto" : `${maxRes}p`;

              const headers = { Origin: PLAYER_URL, Referer: `${PLAYER_URL}/`, "User-Agent": WEB_USER_AGENT, Accept: "*/*" };
              if (item.signCookie) {
                headers[item.signHeaderKey || "X-MB-Token"] = item.signCookie;
                headers.Cookie = item.signCookie;
              }

              streams.push({
                provider: "Sflix",
                server: `Sflix • ${srv.label} [${b.kind}]`,
                quality,
                info: `${b.kind} • ${quality}`,
                url,
                headers
              });
              added = true;
            }
          }
          if (added) break;
        } catch {}
      }
    })
  );

  return streams;
}

module.exports = {
  SFLIX_CATEGORIES,
  fetchCategoryMetas,
  getSflixMeta,
  resolveFromSflixId
};

