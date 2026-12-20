const TMDB_API_KEY = process.env.TMDB_API_KEY || 'b030404650f279792a8d3287232358e3';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';

// Exclude Animation (16), Documentary (99), Kids (10762), News (10763), Reality (10764), Soap (10766), Talk (10767)
const SCRIPTED_TV_EXCLUDE = '16,99,10762,10763,10764,10766,10767';
const SCRIPTED_TV_EXCLUDE_SET = new Set([16, 99, 10762, 10763, 10764, 10766, 10767]);

const detailCache = new Map();
const detailInflight = new Map();
const trendingIdCache = {
  movie: { ids: new Set(), ts: 0 },
  series: { ids: new Set(), ts: 0 },
};
const CACHE_TTL_MS = 10 * 60 * 1000;

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function tomorrowIsoDate() {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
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
    _tmdbId: item.id,
    _popularity: item.popularity || 0,
  };
}

function isCleanScriptedTv(item) {
  const genres = Array.isArray(item.genre_ids) ? item.genre_ids : [];
  if (genres.some((g) => SCRIPTED_TV_EXCLUDE_SET.has(g))) return false;
  const air = item.first_air_date || '';
  if (air && air < '2016-01-01') return false;
  return true;
}

// Trending IDs ko cache karo taaki Hollywood, OTT aur Genre rows me same posters repeat na hon
async function getTrendingIds(type) {
  const bucket = type === 'series' ? trendingIdCache.series : trendingIdCache.movie;
  if (bucket.ids.size > 0 && Date.now() - bucket.ts < CACHE_TTL_MS) {
    return bucket.ids;
  }
  const ep = type === 'series' ? 'tv' : 'movie';
  const data = await fetchJson(`${TMDB_BASE}/trending/${ep}/week?api_key=${TMDB_API_KEY}&page=1`, 7000);
  const ids = new Set();
  for (const item of (data && data.results) || []) {
    if (item && item.id) {
      if (type === 'series' && !isCleanScriptedTv(item)) continue;
      ids.add(item.id);
    }
  }
  if (ids.size > 0) {
    bucket.ids = ids;
    bucket.ts = Date.now();
  }
  return ids;
}

function buildEndpoint(tmdbKey, page) {
  const today = todayIsoDate();
  const tomorrow = tomorrowIsoDate();

  switch (tmdbKey) {
    // Movies
    case 'trending_movies':
      return `${TMDB_BASE}/trending/movie/week?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'popular_movies':
      return `${TMDB_BASE}/movie/popular?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'top_movies':
      return `${TMDB_BASE}/movie/top_rated?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'upcoming_soon':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&primary_release_date.gte=${tomorrow}&with_original_language=en|hi|te|ta&without_genres=99&sort_by=popularity.desc&page=${page}`;
    case 'bollywood_hits':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_original_language=hi&primary_release_date.gte=2022-01-01&primary_release_date.lte=${today}&vote_count.gte=12&without_genres=16,99&sort_by=popularity.desc&page=${page}`;
    case 'hollywood_picks':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_original_language=en&primary_release_date.gte=2023-01-01&primary_release_date.lte=${today}&vote_count.gte=250&without_genres=16,99&sort_by=popularity.desc&page=${page}`;

    // Curated Modern Movie Collections (mutually exclusive genres, 2019+)
    case 'action_scifi':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=28|878&without_genres=16,99,27,10749,9648&primary_release_date.gte=2019-01-01&primary_release_date.lte=${today}&vote_count.gte=600&sort_by=vote_average.desc&page=${page}`;
    case 'thriller_mystery':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=53,9648&without_genres=16,99,27,28,878,10749&primary_release_date.gte=2019-01-01&primary_release_date.lte=${today}&vote_count.gte=300&sort_by=vote_average.desc&page=${page}`;
    case 'horror':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=27&without_genres=16,99,28,878,10749,35&primary_release_date.gte=2020-01-01&primary_release_date.lte=${today}&vote_count.gte=200&sort_by=popularity.desc&page=${page}`;
    case 'romance':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=10749&without_genres=16,99,27,28,878,53&primary_release_date.gte=2020-01-01&primary_release_date.lte=${today}&vote_count.gte=200&sort_by=vote_average.desc&page=${page}`;

    // Series & Pure OTT Originals
    case 'trending_tv':
      return `${TMDB_BASE}/trending/tv/week?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'popular_tv':
      return `${TMDB_BASE}/tv/popular?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'top_tv':
      return `${TMDB_BASE}/tv/top_rated?api_key=${TMDB_API_KEY}&page=${page}`;
    case 'new_tv':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&first_air_date.gte=${today}&sort_by=first_air_date.desc&without_genres=${SCRIPTED_TV_EXCLUDE}&page=${page}`;
    case 'indian_ott':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_origin_country=IN&with_original_language=hi|ta|te|ml&first_air_date.gte=2019-01-01&first_air_date.lte=${today}&vote_count.gte=20&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=vote_average.desc&page=${page}`;
    case 'ott_netflix':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=213&first_air_date.gte=2020-01-01&first_air_date.lte=${today}&vote_count.gte=100&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=popularity.desc&page=${page}`;
    case 'ott_prime':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=1024&first_air_date.gte=2020-01-01&first_air_date.lte=${today}&vote_count.gte=50&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=popularity.desc&page=${page}`;
    case 'ott_hotstar':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=3919|2739&first_air_date.gte=2021-01-01&first_air_date.lte=${today}&vote_count.gte=25&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=popularity.desc&page=${page}`;
    case 'ott_appletv':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=2552&first_air_date.gte=2020-01-01&first_air_date.lte=${today}&vote_count.gte=50&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=popularity.desc&page=${page}`;
    case 'ott_zee5_sony':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_networks=2590|2646&with_origin_country=IN&first_air_date.gte=2020-01-01&first_air_date.lte=${today}&vote_count.gte=5&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=popularity.desc&page=${page}`;

    // Modern Anime, K-Drama & C-Drama (Zero Kids/Variety Shows)
    case 'anime':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_genres=16&with_original_language=ja&without_genres=10762,10763,10764,10767&first_air_date.gte=2018-01-01&first_air_date.lte=${today}&vote_count.gte=150&sort_by=popularity.desc&page=${page}`;
    case 'kdrama':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_original_language=ko&with_genres=18&without_genres=${SCRIPTED_TV_EXCLUDE}&first_air_date.gte=2021-01-01&first_air_date.lte=${today}&vote_count.gte=30&sort_by=popularity.desc&page=${page}`;
    case 'cdrama':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_original_language=zh&with_genres=18&without_genres=${SCRIPTED_TV_EXCLUDE}&first_air_date.gte=2021-01-01&first_air_date.lte=${today}&vote_count.gte=15&sort_by=popularity.desc&page=${page}`;
    case 'anime_movies':
      return `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=16&with_original_language=ja&without_genres=10762,99&sort_by=popularity.desc&page=${page}`;
    case 'japanese_tv':
      return `${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_original_language=ja&without_genres=${SCRIPTED_TV_EXCLUDE}&sort_by=popularity.desc&page=${page}`;
    case 'korean_airing':
      return `${TMDB_BASE}/tv/on_the_air?api_key=${TMDB_API_KEY}&with_original_language=ko&page=${page}`;

    default:
      return `${TMDB_BASE}/trending/movie/week?api_key=${TMDB_API_KEY}&page=${page}`;
  }
}

async function getCatalog(row, extra = {}) {
  const skip = Number(extra.skip || 0);
  const page = Math.floor(skip / 20) + 1;
  const isTrendingRow = row.tmdbKey === 'trending_movies' || row.tmdbKey === 'trending_tv';
  const excludeIds = !isTrendingRow && page === 1 ? await getTrendingIds(row.type) : new Set();

  // Multi-language South Indian Cinema (Telugu, Tamil, Malayalam, Kannada — 2022+ hits)
  if (row.tmdbKey === 'south_cinema') {
    const today = todayIsoDate();
    const langs = ['te', 'ta', 'ml', 'kn'];
    const pages = await Promise.all(
      langs.map((l) =>
        fetchJson(
          `${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_original_language=${l}&primary_release_date.gte=2022-01-01&primary_release_date.lte=${today}&vote_count.gte=20&without_genres=16,99&sort_by=popularity.desc&page=${page}`
        )
      )
    );
    const seen = new Set();
    const cards = [];
    for (const p of pages) {
      for (const item of (p && p.results) || []) {
        if (!item || !item.id || excludeIds.has(item.id)) continue;
        const card = toMetaCard(item, 'movie');
        if (card && !seen.has(card.id)) {
          seen.add(card.id);
          cards.push(card);
        }
      }
    }
    cards.sort((a, b) => b._popularity - a._popularity);
    return { metas: cards.slice(0, 20).map(({ _popularity, _tmdbId, ...m }) => m) };
  }

  const seen = new Set();
  const metas = [];

  async function collectPage(pNum) {
    const data = await fetchJson(buildEndpoint(row.tmdbKey, pNum));
    for (const item of (data && data.results) || []) {
      if (!item || !item.id) continue;
      if (row.tmdbKey === 'trending_tv' && !isCleanScriptedTv(item)) continue;
      if (excludeIds.has(item.id)) continue;
      const card = toMetaCard(item, row.type);
      if (card && !seen.has(card.id)) {
        seen.add(card.id);
        const { _popularity, _tmdbId, ...clean } = card;
        metas.push(clean);
      }
      if (metas.length >= 20) break;
    }
  }

  await collectPage(page);
  // Agar filter/dedup ke baad items kam bache toh next page se top-up kar lo
  if (metas.length < 16 && page === 1) {
    await collectPage(2);
  }

  // Warm trending cache when trending row itself is requested
  if (isTrendingRow && page === 1 && metas.length > 0) {
    const bucket = row.type === 'series' ? trendingIdCache.series : trendingIdCache.movie;
    bucket.ids = new Set(metas.map((m) => Number(m.id.split(':')[2])).filter(Boolean));
    bucket.ts = Date.now();
  }

  return { metas: metas.slice(0, 20) };
}

async function fetchTmdbDetail(mediaType, tmdbId) {
  const cacheKey = `${mediaType}:${tmdbId}`;
  const cached = detailCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;

  if (detailInflight.has(cacheKey)) return detailInflight.get(cacheKey);
  const job = (async () => {
    const ep = mediaType === 'series' ? 'tv' : 'movie';
    const data = await fetchJson(
      `${TMDB_BASE}/${ep}/${tmdbId}?api_key=${TMDB_API_KEY}&append_to_response=external_ids`, 7000
    );
    if (!data) return null;
    detailCache.set(cacheKey, { data, ts: Date.now() });
    if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value);
    return data;
  })().finally(() => detailInflight.delete(cacheKey));
  detailInflight.set(cacheKey, job);
  return job;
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
    originalTitle: d.original_title || d.original_name || null,
    year,
    imdbId,
    season: parsed.season,
    episode: parsed.episode,
  };
}

async function getContextForImdb(type, id) {
  if (!/^tt\d+$/.test(id)) return null;
  const data = await fetchJson(`${TMDB_BASE}/find/${id}?api_key=${TMDB_API_KEY}&external_source=imdb_id`, 8000);
  const hit = (type === 'series' ? data?.tv_results : data?.movie_results)?.[0];
  if (!hit?.id) return null;
  return getStreamContext(type, `tmdb:${type}:${hit.id}`).then(ctx => ctx && ({ ...ctx, tmdbId: hit.id }));
}

module.exports = {
  getCatalog,
  getMeta,
  getStreamContext,
  getContextForImdb,
};

