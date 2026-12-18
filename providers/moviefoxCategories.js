const axios = require("axios");
const netnaijabox = require("./netnaijabox");
const play4u = require("./play4u");
const sflix = require("./sflix");

const TMDB_GENRE_IDS = {
  Action: 28,
  Adventure: 12,
  Animation: 16,
  Comedy: 35,
  Crime: 80,
  Drama: 18,
  Family: 10751,
  Fantasy: 14,
  History: 36,
  Horror: 27,
  Mystery: 9648,
  Romance: 10749,
  "Sci-Fi": 878,
  Thriller: 53,
  War: 10752
};

function hasTmdbKey() {
  return Boolean(process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY);
}

function tmdbRequest(path, params = {}) {
  const token = process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN;
  const key = process.env.TMDB_API_KEY;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  return axios.get("https://api.themoviedb.org/3" + path, {
    params: token ? params : { ...params, api_key: key },
    headers,
    timeout: 6000
  });
}

const sections = [
  ["live-indian", "tv", "📡 Indian Live TV", "live"],
  ["live-sports", "tv", "🏏 Live Sports", "sports"],
  ["trending", "movie", "📈 Trending Now", "trending", true],
  ["cinema-spotlight", "movie", "🔥 Cinema Spotlight", "now_playing"],
  ["bollywood-hits", "movie", "🎬 Bollywood Blockbusters", "bollywood"],
  ["south-cinema", "movie", "⚡ South Indian Cinema", "south"],
  ["hollywood-picks", "movie", "🌟 Hollywood Premieres", "hollywood"],
  ["tv", "series", "📺 TV Shows", "tv", true],
  ["series-top", "series", "🎬 Global Web Series", "series_top"],
  ["ott-zee5", "series", "🟣 ZEE5 Serials & Originals", "zee5"],
  ["ott-sonyliv", "series", "🟢 SonyLIV & Sony SAB", "sonyliv"],
  ["ott-hotstar", "series", "✨ JioHotstar & Star Serials", "hotstar"],
  ["ott-indian-other", "series", "🇮🇳 Other Indian OTT Series", "indian_other"],
  ["anime", "series", "⛩️ Anime", "anime"],
  ["dramas", "series", "🎭 Dramas", "dramas"],
  ["drama-korean", "series", "💫 Original K-Drama", "korean"],
  ["drama-chinese", "series", "🏮 Original C-Drama", "chinese"],
  ["genres", "movie", "🗂️ Genres", "genres"],
  ["universes", "movie", "🌌 Universes", "universes"],
  ["studios", "movie", "🏢 Studios & Streaming", "studios"],
  ["genre-superhero", "movie", "🦸 Superhero", "superhero"],
  ["genre-mind-bending", "movie", "🧠 Mind-Bending", "mind_bending"],
  ["genre-action", "movie", "💥 Action & Crime Thrillers", "action"],
  ["genre-scifi", "movie", "🚀 Sci-Fi & Fantasy Worlds", "scifi"],
  ["genre-horror", "movie", "👁️ Horror & Dark Mystery", "horror"],
  ["genre-romance", "movie", "❤️ Romance & Feel-Good", "romance"],
  ["upcoming-soon", "movie", "⏳ Coming Soon", "upcoming"]
];

const catalogs = sections.map(([slug, type, name, mode, searchable]) => {
  const extra = [{ name: "skip" }];
  if (searchable) extra.push({ name: "search" });
  if (mode === "genres") extra.push({ name: "genre", options: Object.keys(TMDB_GENRE_IDS) });
  return { id: "fox-" + slug, type, name, extra };
});

const modes = new Map(sections.map(([slug, , , mode]) => ["fox-" + slug, mode]));

function queryFor(mode, type, page, genre = "") {
  const today = new Date().toISOString().slice(0, 10);
  const path = type === "series" ? "/discover/tv" : "/discover/movie";
  const q = { page, sort_by: "popularity.desc", "vote_count.gte": 10 };
  if (type === "series") q["first_air_date.lte"] = today;
  else q["primary_release_date.lte"] = today;

  switch (mode) {
    case "trending": return ["/trending/movie/week", { page }];
    case "now_playing": return ["/movie/now_playing", { page }];
    case "upcoming": delete q["primary_release_date.lte"]; q["primary_release_date.gte"] = today; break;
    case "bollywood": q.with_original_language = "hi"; break;
    case "south": q.with_original_language = "ta|te|ml|kn"; break;
    case "hollywood": q.with_original_language = "en"; break;
    case "series_top": q.sort_by = "vote_average.desc"; q["vote_count.gte"] = 100; break;
    case "zee5": q.with_networks = "2590|1112"; break;
    case "sonyliv": q.with_networks = "2646|165|1019"; break;
    case "hotstar": q.with_networks = "3919|189|447|2739"; break;
    case "indian_other": q.with_networks = "3385|2964|2890|4286|1536"; break;
    case "anime": q.with_genres = 16; q.with_original_language = "ja"; break;
    case "dramas": q.with_original_language = "ko|zh|tr"; break;
    case "korean": q.with_original_language = "ko"; break;
    case "chinese": q.with_original_language = "zh"; break;
    case "genres":
      if (genre && TMDB_GENRE_IDS[genre]) q.with_genres = TMDB_GENRE_IDS[genre];
      else q.sort_by = "vote_average.desc";
      break;
    case "universes": q.with_companies = "420|12|2"; break;
    case "studios": q.with_companies = "2|3|4|5|7|21|33"; break;
    case "superhero": q.with_genres = "28,878,12"; break;
    case "mind_bending": q.with_genres = "9648,53,878"; break;
    case "action": q.with_genres = "28|80"; break;
    case "scifi": q.with_genres = "878|14"; break;
    case "horror": q.with_genres = "27|9648"; break;
    case "romance": q.with_genres = 10749; break;
  }
  return [path, q];
}

function toMeta(item, type) {
  if (!item?.id || !item.poster_path) return null;
  const name = item.title || item.name;
  if (!name) return null;
  const date = item.release_date || item.first_air_date || "";
  return {
    id: `tmdb:${type}:${item.id}`,
    type,
    name,
    poster: "https://image.tmdb.org/t/p/w500" + item.poster_path,
    background: item.backdrop_path ? "https://image.tmdb.org/t/p/w1280" + item.backdrop_path : undefined,
    description: item.overview || undefined,
    releaseInfo: date.slice(0, 4) || undefined
  };
}

function extractTmdbNumber(id) {
  const match = String(id || "").match(/^tmdb:(?:(?:movie|series|tv):)?([0-9]+)$/);
  return match?.[1] || "";
}

async function resolveTmdbFromWeb(type, tmdbId) {
  try {
    const kind = type === "series" ? "tv" : "movie";
    const { data: html } = await axios.get(`https://www.themoviedb.org/${kind}/${tmdbId}`, {
      timeout: 3500,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });
    const text = String(html || "");
    const titleTag = text.match(/<title>([^<]+)<\/title>/i)?.[1] || "";
    const ogTitle = text.match(/property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1]
      || text.match(/content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1] || "";
    const cleanedTitleTag = titleTag.replace(/\s*[—–-]\s*The Movie Database.*$/i, "").trim();
    const yearMatch = cleanedTitleTag.match(/\((\d{4})\)/);
    const title = (ogTitle || cleanedTitleTag.replace(/\(\d{4}\)/g, "")).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").trim();
    const year = yearMatch?.[1] || "";
    const imdbId = text.match(/imdb\.com\/title\/(tt\d+)/i)?.[1] || "";
    return title ? { title, year, imdbId } : {};
  } catch {
    return {};
  }
}

async function fetchMeta(type, id) {
  const tmdbNum = extractTmdbNumber(id);
  if (!tmdbNum || !hasTmdbKey()) return null;
  const path = type === "series" ? "tv" : "movie";
  const { data } = await tmdbRequest(`/${path}/${tmdbNum}`, { append_to_response: "external_ids" });
  const meta = toMeta(data, type);
  if (!meta) return null;
  meta.id = id;
  if (type === "series") {
    meta.videos = (data.seasons || [])
      .filter((s) => s.season_number > 0)
      .flatMap((s) =>
        Array.from({ length: s.episode_count || 0 }, (_, n) => ({
          id: `${id}:${s.season_number}:${n + 1}`,
          title: `Episode ${n + 1}`,
          season: s.season_number,
          episode: n + 1
        }))
      );
  }
  return meta;
}

async function resolveId(type, tmdbId) {
  if (!tmdbId) return {};
  if (hasTmdbKey()) {
    try {
      const path = type === "series" ? "tv" : "movie";
      const { data } = await tmdbRequest(`/${path}/${tmdbId}`, { append_to_response: "external_ids" });
      const title = data.title || data.name || "";
      if (title) {
        return {
          title,
          year: (data.release_date || data.first_air_date || "").slice(0, 4),
          imdbId: data.imdb_id || data.external_ids?.imdb_id || ""
        };
      }
    } catch (_) {}
  }
  return resolveTmdbFromWeb(type, tmdbId);
}

async function fallbackCatalog(mode, type, { skip = 0, search = "", genre = "" }) {
  try {
    if (search) {
      const [nnb, p4u] = await Promise.all([
        netnaijabox.fetchCategoryMetas(type === "series" ? "top_series" : "trending_movies", { search, skip }).catch(() => []),
        play4u.fetchPlay4uCatalog({ type, search, skip }).catch(() => [])
      ]);
      return [...nnb, ...p4u].filter((x) => x.type === type);
    }

    const p4uGenre = genre ? genre.toLowerCase().replace(/[^a-z0-9]+/g, "") : "";
    switch (mode) {
      case "sports": return netnaijabox.fetchCategoryMetas("live", { skip });
      case "now_playing": return netnaijabox.fetchCategoryMetas("cinema", { skip });
      case "bollywood": return play4u.fetchPlay4uCatalog({ catKey: "bollywood", type: "movie", skip });
      case "south": return netnaijabox.fetchCategoryMetas("south_indian", { skip });
      case "hollywood": return play4u.fetchPlay4uCatalog({ catKey: "hollywood", type: "movie", skip });
      case "tv":
      case "series_top": return netnaijabox.fetchCategoryMetas("top_series", { skip });
      case "zee5":
      case "sonyliv":
      case "hotstar":
      case "indian_other": return netnaijabox.fetchCategoryMetas("indian_drama", { skip });
      case "anime": return netnaijabox.fetchCategoryMetas("anime", { skip });
      case "dramas": return netnaijabox.fetchCategoryMetas("asian_drama", { skip });
      case "korean": return sflix.fetchCategoryMetas("kdrama", { skip });
      case "chinese": return sflix.fetchCategoryMetas("cdrama", { skip });
      case "action": return play4u.fetchPlay4uCatalog({ catKey: "action", type: "movie", skip });
      case "horror": return play4u.fetchPlay4uCatalog({ catKey: "horror", type: "movie", skip });
      case "romance": return play4u.fetchPlay4uCatalog({ catKey: "romance", type: "movie", skip });
      case "scifi": return play4u.fetchPlay4uCatalog({ catKey: "fantasy", type: "movie", skip });
      case "genres": return play4u.fetchPlay4uCatalog({ catKey: p4uGenre || "movies", type: "movie", skip });
      default:
        return netnaijabox.fetchCategoryMetas(type === "series" ? "top_series" : "trending_movies", { skip });
    }
  } catch {
    return [];
  }
}

async function fetchCatalog(id, type, opts = {}) {
  const skip = typeof opts === "number" ? opts : Number(opts.skip) || 0;
  const search = typeof opts === "object" ? String(opts.search || "").trim() : "";
  const genre = typeof opts === "object" ? String(opts.genre || "").trim() : "";

  const mode = modes.get(id);
  if (!mode) return [];
  if (mode === "live") return fetchLive(skip);
  if (mode === "sports") return netnaijabox.fetchCategoryMetas("live", { skip });

  if (hasTmdbKey()) {
    try {
      const page = Math.floor(skip / 20) + 1;
      if (page > 250) return [];
      const [path, query] = search
        ? [type === "series" ? "/search/tv" : "/search/movie", { query: search, page }]
        : queryFor(mode, type, page, genre);
      const { data } = await tmdbRequest(path, query);
      const items = (data?.results || []).map((item) => toMeta(item, type)).filter(Boolean).slice(skip % 20);
      if (items.length) return items;
    } catch (_) {}
  }

  return fallbackCatalog(mode, type, { skip, search, genre });
}

let cachedLive = [];
let cachedLiveExp = 0;

async function fetchLive(skip = 0) {
  if (cachedLive.length && Date.now() < cachedLiveExp) return cachedLive.slice(skip, skip + 24);
  try {
    const { data } = await axios.get("https://iptv-org.github.io/iptv/countries/in.m3u", { timeout: 6500, responseType: "text" });
    const rows = [];
    const lines = String(data).split(/\r?\n/);
    let name = "";
    let poster = "";
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.startsWith("#EXTINF")) {
        name = line.split(",").slice(1).join(",").trim();
        poster = line.match(/tvg-logo="([^"]+)"/)?.[1] || "";
      } else if (/^https?:\/\//i.test(line) && name) {
        const safePoster =
          /^https:\/\//i.test(poster) && !poster.endsWith(".svg")
            ? poster
            : "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg";
        const id = "fox-live:" + Buffer.from(JSON.stringify({ name, poster: safePoster, url: line })).toString("base64url");
        rows.push({ id, type: "tv", name, poster: safePoster });
        name = "";
        poster = "";
      }
    }
    if (rows.length) {
      cachedLive = rows;
      cachedLiveExp = Date.now() + 15 * 60 * 1000;
    }
    return rows.slice(skip, skip + 24);
  } catch {
    return [];
  }
}

function liveMeta(id) {
  const channel = decodeLive(id);
  return channel && { id, type: "tv", name: channel.name, poster: channel.poster };
}

function liveStream(id) {
  const channel = decodeLive(id);
  return channel && { name: "MovieFox Live TV", title: channel.name, url: channel.url };
}

function decodeLive(id) {
  if (!id.startsWith("fox-live:") || id.length > 3000) return null;
  try {
    const channel = JSON.parse(Buffer.from(id.slice(9), "base64url").toString("utf8"));
    return channel.name && /^https?:\/\//i.test(channel.url) ? channel : null;
  } catch (_) {
    return null;
  }
}

module.exports = { catalogs, fetchCatalog, fetchMeta, resolveId, liveMeta, liveStream };

