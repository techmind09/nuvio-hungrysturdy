const axios = require("axios");
const { resolveExtractorUrls, unescapeUrl } = require("./extractors");
const { pickBestMatch, shortLangTag, normalizeQuality } = require("./titleMatcher");

const INFO_API = "https://animesalt.streamindia.co.in/api";
const EXTRACT_APIS = ["https://anime.streamindia.co.in/api", "https://animesalt.streamindia.co.in/api"];
const HEADERS = { Accept: "application/json", Referer: "https://toonplay.in/", Origin: "https://toonplay.in" };

function parseItems(data) {
  const arr = data?.results || data?.data?.results || data?.data?.anime || (Array.isArray(data?.data) ? data.data : []) || [];
  return arr.filter((x) => x?.id && x?.title).map((x) => ({
    id: String(x.id),
    title: String(x.title),
    type: String(x.type || "").toLowerCase().includes("movie") || String(x.id).startsWith("movies-") ? "series_or_movie_m" : "series"
  }));
}

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  try {
    let items = [];
    try {
      const { data } = await axios.get(`${INFO_API}/search?q=${encodeURIComponent(title)}`, { timeout: 3500, headers: HEADERS });
      items = parseItems(data).map((x) => ({ ...x, type: x.type === "series_or_movie_m" ? "movie" : "series" }));
    } catch {}

    if (!items.length) {
      try {
        const { data } = await axios.get(`${INFO_API}/home`, { timeout: 3500, headers: HEADERS });
        const d = data?.data || {};
        for (const sec of ["trending", "popular_series", "popular_movies", "latest_releases", "global_latest_releases"]) {
          for (const x of d[sec] || []) {
            if (x?.id && x?.title) {
              items.push({
                id: String(x.id),
                title: String(x.title),
                type: String(x.type || "").toLowerCase().includes("movie") ? "movie" : "series"
              });
            }
          }
        }
      } catch {}
    }

    let picked = pickBestMatch(items, title, (x) => x.title, { year, type, season, altTitles }, 52);
    if (!picked) {
      const slug = title.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
      const guessId = `${type === "movie" ? "movies" : "series"}-${slug}`;
      try {
        const { data: gInfo } = await axios.get(`${INFO_API}/info?id=${encodeURIComponent(guessId)}`, { timeout: 3000, headers: HEADERS });
        if (gInfo?.anime?.title || gInfo?.data?.title) {
          picked = { item: { id: guessId, title: gInfo?.anime?.title || gInfo?.data?.title }, score: 90, matchedTitle: gInfo?.anime?.title || gInfo?.data?.title };
        }
      } catch {}
    }
    if (!picked) return [];

    const slugId = picked.item.id;
    const cleanSlug = slugId.replace(/^(?:series|movies|movie)-/, "");
    const candidateEpUrls = [];

    try {
      const { data: infoRes } = await axios.get(`${INFO_API}/info?id=${encodeURIComponent(slugId)}`, { timeout: 3500, headers: HEADERS });
      const anime = infoRes?.anime || infoRes?.data;
      if (anime?.seasonsList?.length) {
        const sObj = anime.seasonsList.find((s) => Number(s.season) === Number(season)) || anime.seasonsList[0];
        const epObj = type === "movie"
          ? sObj?.episodes?.[0]
          : (sObj?.episodes || []).find((e) => Number(e.number) === Number(episode)) || sObj?.episodes?.[Number(episode) - 1];
        const epId = String(epObj?.id || "").replace(/^\/+|\/+$/g, "");
        if (epId.startsWith("http")) candidateEpUrls.push(epId);
        else if (epId) candidateEpUrls.push(`https://animesalt.cx/${epId}/`);
      }
    } catch {}

    if (type === "movie") {
      candidateEpUrls.push(`https://animesalt.cx/movies/${cleanSlug}/`);
      candidateEpUrls.push(`https://animesalt.cx/episode/${cleanSlug}-1x1/`);
    } else {
      candidateEpUrls.push(`https://animesalt.cx/episode/${cleanSlug}-${season}x${episode}/`);
    }

    const playerList = [];
    for (const epUrl of [...new Set(candidateEpUrls)].slice(0, 2)) {
      const enc = encodeURIComponent(epUrl);
      const responses = await Promise.all(
        EXTRACT_APIS.map((api) => axios.get(`${api}/extract?url=${enc}`, { timeout: 3800, headers: HEADERS }).then((r) => r.data?.data).catch(() => null))
      );
      for (const d of responses) {
        if (!d) continue;
        for (const srv of d.watchServers || []) {
          if (srv?.url) playerList.push({ name: srv.name || "Server", url: srv.url });
        }
        (d.videoPlayerUrls || []).forEach((u, i) => { if (u) playerList.push({ name: `Server ${i + 1}`, url: u }); });
        if (d.videoPlayerUrl) playerList.push({ name: "Primary", url: d.videoPlayerUrl });
      }
      if (playerList.length) break;
    }

    const distinct = [];
    const seenPlayer = new Set();
    for (const p of playerList) {
      if (!seenPlayer.has(p.url)) {
        seenPlayer.add(p.url);
        distinct.push(p);
      }
    }

    const results = [];
    const seenUrl = new Set();

    await Promise.all(
      distinct.slice(0, 6).map(async ({ name: srvName, url: playerUrl }) => {
        if (playerUrl.includes("data=")) {
          try {
            let dec = decodeURIComponent(playerUrl);
            if (dec.includes("%3D") || dec.includes("%2F")) dec = decodeURIComponent(dec);
            const rawB64 = dec.split("data=")[1].split("&")[0].replace(/\s/g, "+");
            const arr = JSON.parse(Buffer.from(rawB64, "base64").toString("utf8"));
            if (!Array.isArray(arr)) return;
            await Promise.all(
              arr.slice(0, 5).map(async (entry) => {
                const lang = entry?.language || "Multi";
                const inner = unescapeUrl(entry?.link || "");
                if (!inner) return;
                const resolved = await resolveExtractorUrls(inner, "https://animesalt.streamindia.co.in/");
                for (const r of resolved) {
                  if (!r.url || seenUrl.has(r.url)) continue;
                  seenUrl.add(r.url);
                  results.push({
                    provider: "ToonPlay",
                    server: `⛩️ ToonPlay • ${shortLangTag(lang) || lang}`,
                    quality: normalizeQuality(r.quality || "HD"),
                    lang,
                    info: `${lang} • ${srvName} [${r.server}]`,
                    url: r.url,
                    headers: r.headers,
                    matchScore: picked.score,
                    matchedTitle: picked.matchedTitle
                  });
                }
              })
            );
          } catch {}
        } else {
          const resolved = await resolveExtractorUrls(playerUrl, "https://toonplay.in/");
          for (const r of resolved) {
            if (!r.url || seenUrl.has(r.url)) continue;
            seenUrl.add(r.url);
            results.push({
              provider: "ToonPlay",
              server: `⛩️ ToonPlay • ${r.server}`,
              quality: normalizeQuality(r.quality || "HD"),
              lang: "MULTI",
              info: `${srvName} [${r.server}]`,
              url: r.url,
              headers: r.headers,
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
