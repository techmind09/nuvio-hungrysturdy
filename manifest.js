const CATALOG_ROWS = [
  // Movies
  { id: 'latest_movies', siteId: 'v', path: '', name: 'Latest Movies', type: 'movie', searchable: true },
  { id: 'bollywood', siteId: 'r', path: 'bollywood', name: 'Bollywood', type: 'movie' },
  { id: 'hindi_dubbed', siteId: 'r', path: 'hindi-dubbed-movies', name: 'Hindi Dubbed', type: 'movie' },
  { id: 'dual_audio_movies', siteId: 'v', path: 'dual-audio-movies', name: 'Dual Audio Movies', type: 'movie' },

  // Series
  { id: 'web_series', siteId: 'v', path: 'dual-audio-series', name: 'Web Series', type: 'series', searchable: true },
  { id: 'kdrama', siteId: 'v', path: 'korean-series', name: 'K-Drama', type: 'series' },

  // Anime
  { id: 'anime', siteId: 'v', path: 'anime-series', name: 'Anime', type: 'series' },

  // OTT
  { id: 'ott_netflix', siteId: 'v', path: 'web-series/netflix', name: 'Netflix', type: 'series' },
  { id: 'ott_prime', siteId: 'v', path: 'web-series/amazon-prime-video', name: 'Prime Video', type: 'series' },
  { id: 'ott_appletv', siteId: 'v', path: 'web-series/apple-tv', name: 'Apple TV+', type: 'series' },
  { id: 'ott_jiohotstar', siteId: 'v', path: 'web-series/jiohotstar', name: 'JioHotstar', type: 'series' },

  // Languages
  { id: 'lang_tamil', siteId: 'r', path: 'tamil', name: 'Tamil', type: 'movie' },
  { id: 'lang_telugu', siteId: 'r', path: 'telugu', name: 'Telugu', type: 'movie' },
  { id: 'lang_malayalam', siteId: 'r', path: 'malayalam', name: 'Malayalam', type: 'movie' },
  { id: 'lang_kannada', siteId: 'r', path: 'kannada', name: 'Kannada', type: 'movie' },
  { id: 'lang_punjabi', siteId: 'r', path: 'punjabi', name: 'Punjabi', type: 'movie' },
  { id: 'lang_marathi', siteId: 'r', path: 'marathi', name: 'Marathi', type: 'movie' },
  { id: 'lang_bengali', siteId: 'r', path: 'bengali', name: 'Bengali', type: 'movie' },
  { id: 'lang_gujarati', siteId: 'r', path: 'gujarati', name: 'Gujarati', type: 'movie' },
];

const manifest = {
  id: 'com.hungrysturdy.hungrysturdy-vegamovies',
  version: '1.0.3',
  name: 'HungrySturdy',
  description: 'Movies, Web Series, Anime, OTT & Regional Languages with fast direct servers for Nuvio/Stremio.',
  logo: 'https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg',
  types: ['movie', 'series'],
  resources: [
    'catalog',
    {
      name: 'meta',
      types: ['movie', 'series'],
      idPrefixes: ['vega:'],
    },
    {
      name: 'stream',
      types: ['movie', 'series'],
      idPrefixes: ['vega:', 'tt'],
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
  idPrefixes: ['vega:', 'tt'],
};

module.exports = { manifest, CATALOG_ROWS };

