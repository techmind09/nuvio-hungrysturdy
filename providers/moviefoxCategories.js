const axios = require('axios');

function tmdbRequest(path, params = {}) {
  const token = process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN;
  const key = process.env.TMDB_API_KEY;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  return axios.get('https://api.themoviedb.org/3' + path, {
    params: token ? params : { ...params, api_key: key },
    headers,
    timeout: 10000
  });
}

const sections = [
  ['live-indian', 'tv', '📡 Indian Live TV', 'live'],
  ['trending', 'movie', '📈 Trending Now', 'trending'],
  ['cinema-spotlight', 'movie', '🔥 Cinema Spotlight', 'now_playing'],
  ['bollywood-hits', 'movie', '🎬 Bollywood Blockbusters', 'bollywood'],
  ['south-cinema', 'movie', '⚡ South Indian Cinema', 'south'],
  ['hollywood-picks', 'movie', '🌟 Hollywood Premieres', 'hollywood'],
  ['tv', 'series', '📺 TV Shows', 'tv'],
  ['series-top', 'series', '🎬 Global Web Series', 'series_top'],
  ['ott-zee5', 'series', '🟣 ZEE5 Serials & Originals', 'zee5'],
  ['ott-sonyliv', 'series', '🟢 SonyLIV & Sony SAB', 'sonyliv'],
  ['ott-hotstar', 'series', '✨ JioHotstar & Star Serials', 'hotstar'],
  ['ott-indian-other', 'series', '🇮🇳 Other Indian OTT Series', 'indian_other'],
  ['anime', 'series', '⛩️ Anime', 'anime'],
  ['dramas', 'series', '🎭 Dramas', 'dramas'],
  ['drama-korean', 'series', '💫 Original K-Drama', 'korean'],
  ['drama-chinese', 'series', '🏮 Original C-Drama', 'chinese'],
  ['genres', 'movie', '🗂️ Genres', 'trending'],
  ['universes', 'movie', '🌌 Universes', 'universes'],
  ['studios', 'movie', '🏢 Studios & Streaming', 'studios'],
  ['genre-superhero', 'movie', '🦸 Superhero', 'superhero'],
  ['genre-mind-bending', 'movie', '🧠 Mind-Bending', 'mind_bending'],
  ['genre-action', 'movie', '💥 Action & Crime Thrillers', 'action'],
  ['genre-scifi', 'movie', '🚀 Sci-Fi & Fantasy Worlds', 'scifi'],
  ['genre-horror', 'movie', '👁️ Horror & Dark Mystery', 'horror'],
  ['genre-romance', 'movie', '❤️ Romance & Feel-Good', 'romance'],
  ['upcoming-soon', 'movie', '⏳ Coming Soon', 'upcoming']
];

const catalogs = sections.map(([slug, type, name]) => ({
  id: 'fox-' + slug,
  type,
  name,
  extra: [{ name: 'skip' }]
}));
const modes = new Map(sections.map(([slug, , , mode]) => ['fox-' + slug, mode]));

function queryFor(mode, type, page) {
  const today = new Date().toISOString().slice(0, 10);
  const path = type === 'series' ? '/discover/tv' : '/discover/movie';
  const q = { page, sort_by: 'popularity.desc', 'vote_count.gte': 10 };
  if (type === 'series') q['first_air_date.lte'] = today;
  else q['primary_release_date.lte'] = today;
  switch (mode) {
    case 'trending': return ['/trending/movie/week', { page }];
    case 'now_playing': return ['/movie/now_playing', { page }];
    case 'upcoming': delete q['primary_release_date.lte']; q['primary_release_date.gte'] = today; break;
    case 'bollywood': q.with_original_language = 'hi'; break;
    case 'south': q.with_original_language = 'ta|te|ml|kn'; break;
    case 'hollywood': q.with_original_language = 'en'; break;
    case 'series_top': q.sort_by = 'vote_average.desc'; q['vote_count.gte'] = 100; break;
    case 'zee5': q.with_networks = '2590|1112'; break;
    case 'sonyliv': q.with_networks = '2646|165|1019'; break;
    case 'hotstar': q.with_networks = '3919|189|447|2739'; break;
    case 'indian_other': q.with_networks = '3385|2964|2890|4286|1536'; break;
    case 'anime': q.with_genres = 16; q.with_original_language = 'ja'; break;
    case 'dramas': q.with_original_language = 'ko|zh|tr'; break;
    case 'korean': q.with_original_language = 'ko'; break;
    case 'chinese': q.with_original_language = 'zh'; break;
    case 'universes': q.with_companies = '420|12|2'; break;
    case 'studios': q.with_companies = '2|3|4|5|7|21|33'; break;
    case 'superhero': q.with_genres = '28,878,12'; break;
    case 'mind_bending': q.with_genres = '9648,53,878'; break;
    case 'action': q.with_genres = '28|80'; break;
    case 'scifi': q.with_genres = '878|14'; break;
    case 'horror': q.with_genres = '27|9648'; break;
    case 'romance': q.with_genres = 10749; break;
  }
  return [path, q];
}

function toMeta(item, type) {
  if (!item?.id || !item.poster_path) return null;
  const name = item.title || item.name;
  if (!name) return null;
  const date = item.release_date || item.first_air_date || '';
  return {
    id: `tmdb:${type}:${item.id}`,
    type,
    name,
    poster: 'https://image.tmdb.org/t/p/w500' + item.poster_path,
    background: item.backdrop_path ? 'https://image.tmdb.org/t/p/w1280' + item.backdrop_path : undefined,
    description: item.overview || undefined,
    releaseInfo: date.slice(0, 4) || undefined
  };
}

async function fetchMeta(type, id) {
  const match = id.match(/^tmdb:(?:movie|series):([0-9]+)$/);
  const key = process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY;
  if (!match || !key) return null;
  const path = type === 'series' ? 'tv' : 'movie';
  const { data } = await tmdbRequest(`/${path}/${match[1]}`, { append_to_response: 'external_ids' });
  const meta = toMeta(data, type);
  if (meta && type === 'series') {
    meta.videos = (data.seasons || []).filter(s => s.season_number > 0).flatMap(s =>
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
  try {
    const id = `tmdb:${type}:${tmdbId}`;
    const match = id.match(/^tmdb:(?:movie|series):([0-9]+)$/);
    const key = process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY;
    if (!match || !key) return {};
    const path = type === 'series' ? 'tv' : 'movie';
    const { data } = await tmdbRequest(`/${path}/${tmdbId}`, { append_to_response: 'external_ids' });
    return {
      title: data.title || data.name || '',
      year: (data.release_date || data.first_air_date || '').slice(0, 4),
      imdbId: data.imdb_id || data.external_ids?.imdb_id || ''
    };
  } catch (_) { return {}; }
}

async function fetchCatalog(id, type, skip) {
  const mode = modes.get(id);
  if (!mode) return [];
  if (mode === 'live') return fetchLive(skip);
  const key = process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY;
  if (!key) return [];
  const page = Math.floor(skip / 20) + 1;
  if (page > 250) return [];
  const [path, query] = queryFor(mode, type, page);
  const { data } = await tmdbRequest(path, query);
  return (data?.results || []).map(item => toMeta(item, type)).filter(Boolean).slice(skip % 20);
}

async function fetchLive(skip) {
  const { data } = await axios.get('https://iptv-org.github.io/iptv/countries/in.m3u', { timeout: 10000, responseType: 'text' });
  const rows = [];
  const lines = String(data).split(/\r?\n/);
  let name = '', poster = '';
  for (const line of lines) {
    if (line.startsWith('#EXTINF')) {
      name = line.split(',').slice(1).join(',').trim();
      poster = line.match(/tvg-logo="([^"]+)"/)?.[1] || '';
    } else if (/^https:\/\//.test(line) && name && /^https:\/\//.test(poster) && !poster.endsWith('.svg')) {
      const id = 'fox-live:' + Buffer.from(JSON.stringify({ name, poster, url: line })).toString('base64url');
      rows.push({ id, type: 'tv', name, poster });
      name = poster = '';
    }
  }
  return rows.slice(skip, skip + 24);
}

function liveMeta(id) {
  const channel = decodeLive(id);
  return channel && { id, type: 'tv', name: channel.name, poster: channel.poster };
}

function liveStream(id) {
  const channel = decodeLive(id);
  return channel && { name: 'MovieFox Live TV', title: channel.name, url: channel.url };
}

function decodeLive(id) {
  if (!id.startsWith('fox-live:') || id.length > 3000) return null;
  try {
    const channel = JSON.parse(Buffer.from(id.slice(9), 'base64url').toString('utf8'));
    return channel.name && /^https:\/\//.test(channel.poster) && /^https:\/\//.test(channel.url) ? channel : null;
  } catch (_) { return null; }
}

module.exports = { catalogs, fetchCatalog, fetchMeta, resolveId, liveMeta, liveStream };
