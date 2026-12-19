const CATALOG_ROWS = [
  // 1. Top Highlights (Home sabse upar premium lagega)
  { id: 'trending_now', source: 'tmdb', tmdbKey: 'trending_movies', name: 'Trending Now', type: 'movie' },
  { id: 'cinema_spotlight', source: 'tmdb', tmdbKey: 'cinema_spotlight', name: 'In Theatres • Spotlight', type: 'movie' },
  { id: 'latest_movies', source: 'vega', siteId: 'v', path: '', name: 'Latest Releases', type: 'movie', searchable: true },
  { id: 'upcoming_soon', source: 'tmdb', tmdbKey: 'upcoming_soon', name: 'Upcoming Soon', type: 'movie' },

  // 2. Indian & Hollywood Movies
  { id: 'bollywood_hits', source: 'tmdb', tmdbKey: 'bollywood_hits', name: 'Bollywood Hits', type: 'movie' },
  { id: 'south_cinema', source: 'tmdb', tmdbKey: 'south_cinema', name: 'South Indian Cinema', type: 'movie' },
  { id: 'hollywood_picks', source: 'tmdb', tmdbKey: 'hollywood_picks', name: 'Hollywood Picks', type: 'movie' },
  { id: 'hindi_dubbed', source: 'vega', siteId: 'r', path: 'hindi-dubbed-movies', name: 'Hindi Dubbed', type: 'movie' },
  { id: 'dual_audio_movies', source: 'vega', siteId: 'v', path: 'dual-audio-movies', name: 'Dual Audio Movies', type: 'movie' },

  // 3. Web Series & OTT Platforms
  { id: 'top_web_series', source: 'tmdb', tmdbKey: 'top_series', name: 'Top Web Series', type: 'series' },
  { id: 'web_series', source: 'vega', siteId: 'v', path: 'dual-audio-series', name: 'Dual Audio Series', type: 'series', searchable: true },
  { id: 'ott_netflix', source: 'tmdb', tmdbKey: 'ott_netflix', name: 'Netflix', type: 'series' },
  { id: 'ott_prime', source: 'tmdb', tmdbKey: 'ott_prime', name: 'Prime Video', type: 'series' },
  { id: 'ott_hotstar', source: 'tmdb', tmdbKey: 'ott_hotstar', name: 'JioHotstar & Star', type: 'series' },
  { id: 'ott_zee5', source: 'tmdb', tmdbKey: 'ott_zee5', name: 'ZEE5 & Zee TV', type: 'series' },
  { id: 'ott_sonyliv', source: 'tmdb', tmdbKey: 'ott_sonyliv', name: 'SonyLIV & Sony SAB', type: 'series' },
  { id: 'ott_appletv', source: 'vega', siteId: 'v', path: 'web-series/apple-tv', name: 'Apple TV+', type: 'series' },
  { id: 'ott_indian_other', source: 'tmdb', tmdbKey: 'ott_indian_other', name: 'MX Player & Indian OTT', type: 'series' },

  // 4. Anime & Asian Dramas
  { id: 'anime', source: 'tmdb', tmdbKey: 'anime', name: 'Anime', type: 'series' },
  { id: 'kdrama', source: 'tmdb', tmdbKey: 'kdrama', name: 'K-Drama', type: 'series' },
  { id: 'cdrama', source: 'tmdb', tmdbKey: 'cdrama', name: 'C-Drama', type: 'series' },
  { id: 'asian_dramas', source: 'tmdb', tmdbKey: 'asian_dramas', name: 'Asian & Turkish Dramas', type: 'series' },

  // 5. MovieFox Special Collections
  { id: 'col_superhero', source: 'tmdb', tmdbKey: 'genre_superhero', name: 'Superhero Blockbusters', type: 'movie' },
  { id: 'col_action', source: 'tmdb', tmdbKey: 'genre_action', name: 'Action & Crime', type: 'movie' },
  { id: 'col_scifi', source: 'tmdb', tmdbKey: 'genre_scifi', name: 'Sci-Fi & Fantasy', type: 'movie' },
  { id: 'col_mindbending', source: 'tmdb', tmdbKey: 'genre_mindbending', name: 'Mind-Bending Thrillers', type: 'movie' },
  { id: 'col_horror', source: 'tmdb', tmdbKey: 'genre_horror', name: 'Horror & Mystery', type: 'movie' },
  { id: 'col_romance', source: 'tmdb', tmdbKey: 'genre_romance', name: 'Romance', type: 'movie' },

  // 6. Regional Languages (Bottom section)
  { id: 'lang_tamil', source: 'vega', siteId: 'r', path: 'tamil', name: 'Tamil Movies', type: 'movie' },
  { id: 'lang_telugu', source: 'vega', siteId: 'r', path: 'telugu', name: 'Telugu Movies', type: 'movie' },
  { id: 'lang_malayalam', source: 'vega', siteId: 'r', path: 'malayalam', name: 'Malayalam Movies', type: 'movie' },
  { id: 'lang_kannada', source: 'vega', siteId: 'r', path: 'kannada', name: 'Kannada Movies', type: 'movie' },
  { id: 'lang_punjabi', source: 'vega', siteId: 'r', path: 'punjabi', name: 'Punjabi Movies', type: 'movie' },
  { id: 'lang_marathi', source: 'vega', siteId: 'r', path: 'marathi', name: 'Marathi Movies', type: 'movie' },
  { id: 'lang_bengali', source: 'vega', siteId: 'r', path: 'bengali', name: 'Bengali Movies', type: 'movie' },
  { id: 'lang_gujarati', source: 'vega', siteId: 'r', path: 'gujarati', name: 'Gujarati Movies', type: 'movie' },
];

const manifest = {
  id: 'com.hungrysturdy.hungrysturdy-vegamovies',
  version: '1.0.4',
  name: 'HungrySturdy',
  description: 'Trending, Spotlight, Bollywood, South, Hollywood, OTT, Anime, K-Drama & Regional Languages for Nuvio/Stremio.',
  logo: 'https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg',
  types: ['movie', 'series'],
  resources: [
    'catalog',
    {
      name: 'meta',
      types: ['movie', 'series'],
      idPrefixes: ['vega:', 'tmdb:'],
    },
    {
      name: 'stream',
      types: ['movie', 'series'],
      idPrefixes: ['vega:', 'tmdb:', 'tt'],
    },
  ],
  catalogs: CATALOG_ROWS.map((row) => ({
    type: row.type,
    id: row.id,
    name: row.name,
    extra: row.searchable
      ? [
          { name: 'search', isRequired: false },
          { name: 'skip', isRequired: false },
        ]
      : [{ name: 'skip', isRequired: false }],
  })),
  idPrefixes: ['vega:', 'tmdb:', 'tt'],
};

module.exports = { manifest, CATALOG_ROWS };

