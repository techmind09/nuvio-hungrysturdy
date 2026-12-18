// All 5 MovieBox-compatible HTML/JSON server definitions.
const MOVIEBOX_SERVERS = [
  ["MoviesDrive", process.env.MOVIESDRIVE_URL || "https://new3.moviesdrive.cyou", "json"],
  ["TheMoviesFlix", process.env.THEMOVIESFLIX_ALT_URL || "https://one.1moviesflix.lol", "html"],
  ["Multimovies", process.env.MULTIMOVIES_ALT_URL || "https://m1.multimovies.bar", "html"],
  ["Movies4u", process.env.MOVIES4U_URL || "https://new6.movies4u.garden", "html"],
  ["BollyFlix", process.env.BOLLYFLIX_URL || "https://bollyflix3.asia", "html"]
];

module.exports = { MOVIEBOX_SERVERS };
