const TMDB_API_KEY = process.env.TMDB_API_KEY || 'b030404650f279792a8d3287232358e3';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';

const detailCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

async function fetchJson(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseTmdbId(rawId) {
  // Format: tmdb:movie:12345  OR  tmdb:series:12345[:season:episode]
  const parts = String(rawId || '').split(':');
  if (parts[0] !== 'tmdb' || parts.length < 3) return null;
  const mediaType = parts[1] === 'series' ? 'series' : 'movie';
  const tmdbId = parts[2];
  if (!/^\d+$/.test(tmdbId)) return null;
  const season = parts[3] !== undefined ? parseInt(parts[3], 10) : null;
  const episode = parts[4] !== undefined ? parseInt(parts[4], 10) : null;
  return {
    mediaType,
    tmdbId,
    season: Number.isFinite(season) ? season : null,
    episode: Number.isFinite(episode) ? episode : null,
  };
}

function toMetaCard(item, type) {
  if (!item || !item.id || !item.poster_path) return null;
  const title = (item.title || item.name || '').trim();
  if (!title) return null;
  const dateStr = item.release_date || item.first_air_date || '';
  const year = dateStr ? dateStr.slice(0, 4) : undefined;
  const rating =
    typeof item.vote_average === 'number' && item.vote_average > 0
      ? item.vote_average.toFixed(1)
      : undefined;

  return {
    id: `tmdb:${type}:${item.id}`,
    type,
    name: title,
    poster: `${POSTER_BASE}${item.poster_path}`,
    posterShape: 'poster',
    background: item.backdrop_path ? `${BACKDROP_BASE}${item.backdrop_path}` : undefined,
    releaseInfo: year,
    imdbRating: rating,
    description: item.overview || undefined,
    _popularity: item.popularity || 0,
  };
}

function buildEndpoint(tmdbKey, page) {
  const today = todayIsoDate();
  const mvRel = `&primary_release_date.lte=${today}&vote_count.gte=15`;
  const tvRel = `&first_air_date.lte=${today}&vote_count.gte=10`;

  switch (tmdbKey) {
    case 'trending_movies':
      return `${TMDB_BASE}/trending/movie/week?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'cinema_spotlight':
      return `${TMDB_BASE}/movie/now_playing?api_key=${TMDB_API_KEY}&region=IN&page=${page}`;
    case 'upcoming_soon':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&primary_release_date.gte=${today}&sort_by=popularity.desc&page=${page}`;
    case 'bollywood_hits':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_original_language=hi&primary_release_date.lte=${today}&vote_count.gte=12&sort_by=popularity.desc&page=${page}`;
    case 'hollywood_picks':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_original_language=en&without_genres=16,27,10749${mvRel}&sort_by=popularity.desc&page=${page}`;
    case 'top_series':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&without_genres=16&without_original_language=ko,zh${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'ott_netflix':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=213&without_genres=16${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'ott_prime':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=1024&without_genres=16${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'ott_hotstar':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=3919|189|447|2739&without_genres=16&sort_by=popularity.desc&page=${page}`;
    case 'ott_zee5':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=2590|1112&without_genres=16&sort_by=popularity.desc&page=${page}`;
    case 'ott_sonyliv':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=2646|165|1019&without_genres=16&sort_by=popularity.desc&page=${page}`;
    case 'ott_indian_other':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=3385|2964|2890|4286|1536&without_genres=16&sort_by=popularity.desc&page=${page}`;
    case 'anime':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_genres=16&with_original_language=ja${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'kdrama':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_original_language=ko&without_genres=16${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'cdrama':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_original_language=zh&without_genres=16${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'asian_dramas':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_original_language=ko|zh|tr&without_genres=16${tvRel}&sort_by=popularity.desc&page=${page}`;
    case 'genre_superhero':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=28,878,12${mvRel}&sort_by=popularity.desc&page=${page}`;
    case 'genre_action':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=28,80&without_genres=16,27,10749,878${mvRel}&sort_by=popularity.desc&page=${page}`;
    case 'genre_scifi':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=878,14&without_genres=16,27${mvRel}&sort_by=popularity.desc&page=${page}`;
    case 'genre_mindbending':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=9648,53,878${mvRel}&sort_by=popularity.desc&page=${page}`;
    case 'genre_horror':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=27,9648&without_genres=16,35,10749${mvRel}&sort_by=popularity.desc&page=${page}`;
    case 'genre_romance':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=10749&without_genres=16,27,28${mvRel}&sort_by=popularity.desc&page=${page}`;
    default:
      return `${TMDB_BASE}/trending/movie/week?api_key=${TMDB_API_KEY}&page=${page}`;
  }
}

async function getCatalog(row, extra = {}) {
  const skip = Number(extra.skip || 0);
  const page = Math.floor(skip / 20) + 1;

  // Multi-language South Indian Cinema (Telugu, Tamil, Malayalam, Kannada)
  if (row.tmdbKey === 'south_cinema') {
    const today = todayIsoDate();
    const langs = ['te', 'ta', 'ml', 'kn'];
    const pages = await Promise.all(
      langs.map((l) =>
        fetchJson(
          `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_original_language=${l}&primary_release_date.lte=${today}&vote_count.gte=8&without_genres=16&sort_by=popularity.desc&page=${page}`
        )
      )
    );
    const seen = new Set();
    const cards = [];
    for (const p of pages) {
      for (const item of (p && p.results) || []) {
        const card = toMetaCard(item, 'movie');
        if (card && !seen.has(card.id)) {
          seen.add(card.id);
          cards.push(card);
        }
      }
    }
    cards.sort((a, b) => b._popularity - a._popularity);
    return { metas: cards.slice(0, 20).map(({ _popularity, ...m }) => m) };
  }

  const endpoint = buildEndpoint(row.tmdbKey, page);
  const data = await fetchJson(endpoint);
  const seen = new Set();
  const metas = [];
  for (const item of (data && data.results) || []) {
    const card = toMetaCard(item, row.type);
    if (card && !seen.has(card.id)) {
      seen.add(card.id);
      const { _popularity, ...clean } = card;
      metas.push(clean);
    }
  }
  return { metas };
}

async function fetchTmdbDetail(mediaType, tmdbId) {
  const cacheKey = `${mediaType}:${tmdbId}`;
  const cached = detailCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;

  const ep = mediaType === 'series' ? 'tv' : 'movie';
  const data = await fetchJson(
    `${TMDB_BASE}/${ep}/${tmdbId}?api_key=${TMDB_API_KEY}&append_to_response=external_ids`
  );
  if (!data) return null;

  detailCache.set(cacheKey, { data, ts: Date.now() });
  if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value);
  return data;
}

async function getMeta(type, id) {
  const parsed = parseTmdbId(id);
  if (!parsed) return { meta: null };

  const d = await fetchTmdbDetail(parsed.mediaType, parsed.tmdbId);
  if (!d) return { meta: null };

  const baseId = `tmdb:${parsed.mediaType}:${parsed.tmdbId}`;
  const title = (d.title || d.name || '').trim();
  const dateStr = d.release_date || d.first_air_date || '';
  const year = dateStr ? dateStr.slice(0, 4) : undefined;
  const imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || undefined;
  const genres = Array.isArray(d.genres) ? d.genres.map((g) => g.name).filter(Boolean) : undefined;

  const meta = {
    id: baseId,
    type: parsed.mediaType,
    name: title,
    poster: d.poster_path ? `${POSTER_BASE}${d.poster_path}` : undefined,
    background: d.backdrop_path ? `${BACKDROP_BASE}${d.backdrop_path}` : undefined,
    description: d.overview || undefined,
    releaseInfo: year,
    imdbRating:
      typeof d.vote_average === 'number' && d.vote_average > 0
        ? d.vote_average.toFixed(1)
        : undefined,
    genres,
    imdb_id: imdbId,
  };

  if (parsed.mediaType === 'series' && Array.isArray(d.seasons)) {
    const validSeasons = d.seasons.filter((s) => s.season_number > 0 && s.episode_count > 0);
    const detailed = await Promise.all(
      validSeasons.slice(0, 5).map(async (s) => {
        const sData = await fetchJson(
          `${TMDB_BASE}/tv/${parsed.tmdbId}/season/${s.season_number}?api_key=${TMDB_API_KEY}`,
          8000
        );
        return [s.season_number, (sData && sData.episodes) || null];
      })
    );
    const seasonMap = new Map(detailed);
    const videos = [];

    for (const s of validSeasons) {
      const eps = seasonMap.get(s.season_number);
      if (Array.isArray(eps) && eps.length > 0) {
        for (const ep of eps) {
          videos.push({
            id: `${baseId}:${s.season_number}:${ep.episode_number}`,
            title: ep.name || `Episode ${ep.episode_number}`,
            season: s.season_number,
            episode: ep.episode_number,
            thumbnail: ep.still_path ? `${POSTER_BASE}${ep.still_path}` : meta.poster,
            overview: ep.overview || undefined,
            released: ep.air_date ? `${ep.air_date}T00:00:00.000Z` : undefined,
          });
        }
      } else {
        for (let e = 1; e <= s.episode_count; e++) {
          videos.push({
            id: `${baseId}:${s.season_number}:${e}`,
            title: `Episode ${e}`,
            season: s.season_number,
            episode: e,
            thumbnail: meta.poster,
          });
        }
      }
    }
    meta.videos = videos;
  }

  return { meta };
}

async function getStreamContext(type, id) {
  const parsed = parseTmdbId(id);
  if (!parsed) return null;
  const d = await fetchTmdbDetail(parsed.mediaType, parsed.tmdbId);
  if (!d) return null;

  const title = (d.title || d.name || '').trim();
  const dateStr = d.release_date || d.first_air_date || '';
  const year = dateStr ? dateStr.slice(0, 4) : null;
  const imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null;

  return {
    type: parsed.mediaType,
    title,
    year,
    imdbId,
    season: parsed.season,
    episode: parsed.episode,
  };
}

module.exports = {
  getCatalog,
  getMeta,
  getStreamContext,
};
