// Site definitions used by the MovieFox stream resolver.  These are kept in
// one place so the API and the provider resolver stay in sync.
const MOVIEFOX_SERVERS = [
  ["UHDMovies", "https://uhdmovies.my", "html"],
  ["VegaMovies", "https://vegamovies.latino", "html"],
  ["ZinkMovies", "https://zinkmovies.com", "html"],
  ["ZinkMovies VIP", "https://zinkmovies.vip", "html"],
  ["Film4K", "https://film4k.net", "html"],
  ["Film4K PL", "https://film4k.pl", "html"],
  ["AllMovieLand", "https://allmovieland.art", "html"],
  // AniVortex exposes an API rather than a WordPress search page.  It is
  // retained in the registry for future API-specific catalogue handling.
  ["AniVortex", "https://api.anivortex.in", "api"]
];

module.exports = { MOVIEFOX_SERVERS };
