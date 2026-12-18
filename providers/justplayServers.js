// All 19 JustPlay-compatible site definitions.
const JUSTPLAY_SERVERS = [
  ["VegaMovies", process.env.VEGAMOVIES_URL || "https://vegamovies.lease", "json"],
  ["4KHDHub", process.env.FOURKHDHUB_URL || "https://4khdhub.one", "html"],
  ["HDHub4u", process.env.HDHUB4U_URL || "https://new17.hdhub4u.cl", "html"],
  ["UHDMovies", process.env.UHDMOVIES_URL || "https://uhdmovies.my", "html"],
  ["VegaMovies Mirror", "https://vegamovies.latino", "html"],
  ["ZinkMovies", "https://zinkmovies.com", "html"],
  ["ZinkMovies VIP", "https://zinkmovies.vip", "html"],
  ["Film4K", "https://film4k.net", "html"],
  ["Film4K PL", "https://film4k.pl", "html"],
  ["AllMovieLand", "https://allmovieland.art", "html"],
  ["Prmovies", "https://prmovies.press", "html"],
  ["DramaVerse", "https://mydverse.com", "html"],
  ["HindiDrama", "https://hindidrama.net", "html"],
  ["KatDrama", "https://katdrama.org", "html"],
  ["KDramaSmaza", "https://kdramasmaza.net", "html"],
  ["YodesiTV", "https://yodesitv.org.in", "html"],
  ["AnimeWorld", "https://watchanimeworld.top", "html"],
  ["HindMoviez", "https://v3.hindmovie.im", "html"],
  ["MovieLinkBD", "https://utdyd7.movielinkbd.de", "html"]
];

module.exports = { JUSTPLAY_SERVERS };
