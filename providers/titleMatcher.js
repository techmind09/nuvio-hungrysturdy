const NUM_WORD_MAP = {
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  i: "1",
  ii: "2",
  iii: "3",
  iv: "4",
  v: "5",
  vi: "6",
  vii: "7",
  viii: "8",
  ix: "9",
  x: "10"
};

const STOP_WORDS = new Set([
  "the", "a", "an", "of", "and", "in", "on", "to", "for", "at", "by", "from", "with"
]);

const NOISE_PHRASE_RE =
  /\b(?:hindi\s*dubbed|bangla\s*dubbed|bengali\s*dubbed|tamil\s*dubbed|telugu\s*dubbed|malayalam\s*dubbed|kannada\s*dubbed|english\s*dubbed|dual\s*audio|multi\s*audio|hin\s*eng|hindi\s*org|esubs?|msubs?|web[- ]?dl|web[- ]?rip|hdrip|bluray|blu[- ]?ray|dvdrip|hdts|hdcam|camrip|predvd|hevc|x264|x265|h\.?264|h\.?265|10bit|60fps|4k|uhd|fhd|2160p|1440p|1080p|720p|480p|360p|hdr10\+?|hdr|dolby|atmos|ddp?5\.?1|aac|ac3|full\s*movie|full\s*series|watch\s*online|download|all\s*episodes?|complete\s*series|complete\s*season|hq\s*dub|uncut|unrated|extended|remastered|nf|amzn|dsnp|jiocinema|hotstar|zee5|sonyliv|mx\s*player|china\s*short\s*drama|korean\s*drama|chinese\s*drama|japanese\s*drama|thai\s*drama|turkish\s*drama|short\s*drama\s*series)\b/gi;

const TRAILING_TAG_RE =
  /\b(?:hindi|hinglish|tamil|telugu|malayalam|kannada|bengali|bangla|punjabi|marathi|gujarati|english|korean|chinese|japanese|thai|turkish|south|indian|dubbed|dub|org|hq|hd|sd|mp4|mkv|avi|sub|eng|hin|tam|tel|mal|kan|ben|multi|dual)\b/gi;

function extractYear(raw = "") {
  const s = String(raw || "");
  const paren = s.match(/\((\s*(?:19|20)\d{2}\s*)\)/);
  if (paren?.[1]) return parseInt(paren[1].trim(), 10);
  const plain = s.match(/\b((?:19|20)\d{2})\b/);
  return plain?.[1] ? parseInt(plain[1], 10) : 0;
}

function extractSeasonFromText(raw = "") {
  const m = String(raw || "").match(/\b(?:season|s)\s*0*(\d{1,2})\b/i);
  return m?.[1] ? parseInt(m[1], 10) : 0;
}

function extractEpisodeFromText(raw = "") {
  const s = String(raw || "");
  const range = s.match(/\b(?:episode|ep\.?|e)[\s._-]*0*(\d+)\s*[-_]\s*0*(\d+)\b/i);
  if (range?.[1] && range?.[2]) {
    return { start: parseInt(range[1], 10), end: parseInt(range[2], 10), isRange: true };
  }
  const seEp = s.match(/\bs0*(\d{1,2})[\s._-]*e0*(\d{1,3})\b/i);
  if (seEp?.[1] && seEp?.[2]) {
    return { season: parseInt(seEp[1], 10), start: parseInt(seEp[2], 10), end: parseInt(seEp[2], 10), isRange: false };
  }
  const single = s.match(/\b(?:episode|ep\.?|e)[\s._-]*0*(\d{1,3})\b/i);
  if (single?.[1]) {
    return { start: parseInt(single[1], 10), end: parseInt(single[1], 10), isRange: false };
  }
  return null;
}

function matchesEpisode(text, season, episode) {
  const targetEp = Number(episode) || 1;
  const targetSe = Number(season) || 1;
  const info = extractEpisodeFromText(text);
  if (!info) return false;
  if (info.season && info.season !== targetSe) return false;
  return targetEp >= info.start && targetEp <= info.end;
}

function cleanTitleText(raw = "") {
  const step1 = String(raw || "")
    .normalize("NFKC")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*(?:dubbed|audio|sub|esub|hindi|tamil|telugu|korean|china|chinese|japanese|thai|turkish|movie|series|season|episode|\d{3,4}p|\b(?:19|20)\d{2}\b)[^)]*\)/gi, " ")
    .replace(/^\s*watch\s+/i, "")
    .replace(/\s*\|\|.*$/, "")
    .replace(/\s*\|\s*(?:complete|full|hindi|watch|all|download).*$/i, "")
    .replace(/\s*[–—-]\s*(?:watch|full|all\s*episodes?|episode\s*\d+|ep\.?\s*\d+).*$/i, "")
    .replace(/\b(?:season|s)\s*0*\d{1,2}(?:\s*(?:to|-)\s*\d{1,2})?\b.*$/i, " ")
    .replace(/\b(?:episode|ep\.?)\s*0*\d+\b.*$/i, " ")
    .replace(NOISE_PHRASE_RE, " ")
    .replace(/\((?:19|20)\d{2}\)/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[ :|–—-]+|[ :|–—-]+$/g, "")
    .trim();

  if (!step1) return "";
  // Strip loose language/format words ONLY if meaningful title text remains
  const step2 = step1
    .replace(TRAILING_TAG_RE, " ")
    .replace(/\s+/g, " ")
    .replace(/^[ :|–—-]+|[ :|–—-]+$/g, "")
    .trim();
  return step2.length >= 2 ? step2 : step1;
}

function slugToTitleAndYear(slug = "") {
  const decoded = String(slug || "").split("?")[0].split("#")[0].replace(/^\/+|\/+$/g, "");
  const year = extractYear(decoded.replace(/[-_]/g, " "));
  const spaced = decoded
    .replace(/[-_]+/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const title = cleanTitleText(spaced) || spaced;
  return { title, year: year ? String(year) : "" };
}

function tokenize(raw = "", { dropStopWords = false } = {}) {
  const base = cleanTitleText(raw)
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  if (!base) return [];
  const rawTokens = base.split(/\s+/).filter(Boolean).map((t) => NUM_WORD_MAP[t] || t);
  if (!dropStopWords) return rawTokens;
  const filtered = rawTokens.filter((t) => !STOP_WORDS.has(t));
  return filtered.length ? filtered : rawTokens;
}

function extractSequelNumber(raw = "") {
  const cleaned = cleanTitleText(raw).toLowerCase();
  const partMatch = cleaned.match(/\b(?:part|chapter|vol|volume)\s*([1-9]|1[0-9]|one|two|three|four|five|six|seven|eight|nine|ten|i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/i);
  if (partMatch?.[1]) {
    const n = NUM_WORD_MAP[partMatch[1].toLowerCase()] || partMatch[1];
    return n === "1" ? "" : n;
  }
  const tokens = tokenize(cleaned);
  if (tokens.length >= 2) {
    const last = tokens[tokens.length - 1];
    if (/^[2-9]$|^1[0-9]$/.test(last)) return last;
    if (tokens.length >= 3 && /^[2-9]$|^1[0-9]$/.test(tokens[1]) && !/^(?:19|20)\d{2}$/.test(tokens[1])) {
      return tokens[1];
    }
  }
  return "";
}

function stripPartMarkers(tokens) {
  return tokens.filter((t) => t !== "part" && t !== "chapter" && t !== "vol" && t !== "volume" && t !== "1");
}

function compact(tokens) {
  return tokens.join("");
}

function scoreSinglePair(wantedRaw, candidateRaw, opts = {}) {
  const wantedTitle = String(wantedRaw || "").trim();
  const candTitle = String(candidateRaw || "").trim();
  if (!wantedTitle || !candTitle) return 0;

  const wClean = cleanTitleText(wantedTitle) || wantedTitle;
  const cClean = cleanTitleText(candTitle) || candTitle;

  const wTokens = stripPartMarkers(tokenize(wClean));
  const cTokens = stripPartMarkers(tokenize(cClean));
  const wCompact = compact(wTokens);
  const cCompact = compact(cTokens);

  if (!wCompact || !cCompact) return 0;

  const wBaseTokens = stripPartMarkers(tokenize(wClean.split(":")[0]));
  const cBaseTokens = stripPartMarkers(tokenize(cClean.split(":")[0]));
  const wBaseCompact = compact(wBaseTokens);
  const cBaseCompact = compact(cBaseTokens);

  let score = 0;

  if (cCompact === wCompact) {
    score = 100;
  } else if (cBaseCompact && wBaseCompact && cBaseCompact === wBaseCompact && wBaseCompact.length >= 4) {
    score = 88;
  } else if (cCompact.startsWith(wCompact) || wCompact.startsWith(cCompact)) {
    const minLen = Math.min(cCompact.length, wCompact.length);
    const maxLen = Math.max(cCompact.length, wCompact.length);
    score = 56 + Math.round(30 * (minLen / maxLen));
  } else if (cCompact.includes(wCompact) && wCompact.length >= 4) {
    score = 52;
  } else if (wCompact.includes(cCompact) && cCompact.length >= 4) {
    score = 50;
  }

  // Token overlap (Jaccard + wanted/candidate coverage)
  const wSet = new Set(stripPartMarkers(tokenize(wClean, { dropStopWords: true })));
  const cSet = new Set(stripPartMarkers(tokenize(cClean, { dropStopWords: true })));
  if (wSet.size && cSet.size) {
    let inter = 0;
    for (const t of wSet) if (cSet.has(t)) inter++;
    const union = wSet.size + cSet.size - inter;
    const jaccard = inter / union;
    const coverageW = inter / wSet.size;
    const coverageC = inter / cSet.size;
    const tokenScore = 38 * jaccard + 24 * Math.max(coverageW, coverageC);
    if (tokenScore > score) score = tokenScore;
    else if (score < 95 && inter > 0) score += 18 * jaccard;
  }

  // Strict sequel / part number guard ("Pushpa 2" != "Pushpa", "Dune: Part Two" != "Dune")
  const wSeq = extractSequelNumber(wClean);
  const cSeq = extractSequelNumber(cClean);
  if (wSeq !== cSeq) {
    const wSub = wClean.includes(":") ? compact(stripPartMarkers(tokenize(wClean.split(":").slice(1).join(" ")))) : "";
    const cSub = cClean.includes(":") ? compact(stripPartMarkers(tokenize(cClean.split(":").slice(1).join(" ")))) : "";
    const sameSubtitle = Boolean(wSub && cSub && wSub.length >= 3 && (cSub.includes(wSub) || wSub.includes(cSub)));
    if (!sameSubtitle) {
      if (wSeq && !cSeq) score -= 50;
      else if (!wSeq && cSeq) score -= 40;
      else if (wSeq && cSeq && wSeq !== cSeq) score -= 65;
    }
  }

  // Year matching
  const targetYear = Number(opts.year) || extractYear(wantedTitle);
  const candYear = Number(opts.candYear) || extractYear(candTitle);
  if (targetYear > 1900 && candYear > 1900) {
    const diff = Math.abs(targetYear - candYear);
    if (diff === 0) score += 18;
    else if (diff === 1) score += 8;
    else if (diff >= 2) score -= 35;
  }

  // Media type matching
  if (opts.type && opts.candType) {
    if (opts.type === opts.candType) score += 10;
    else score -= 20;
  }

  // Season matching for series
  if (opts.type === "series" && Number(opts.season) > 0) {
    const candSe = Number(opts.candSeason) || extractSeasonFromText(candTitle);
    if (candSe > 0) {
      if (candSe === Number(opts.season)) score += 14;
      else score -= 25;
    }
  }

  return Math.max(0, Math.round(score));
}

function scoreTitleMatch(wantedRaw, candidateRaw, opts = {}) {
  const names = [wantedRaw];
  if (Array.isArray(opts.altTitles)) {
    for (const a of opts.altTitles) {
      if (a && String(a).trim() && !names.includes(a)) names.push(String(a).trim());
    }
  }
  let best = 0;
  for (const w of names) {
    const s = scoreSinglePair(w, candidateRaw, opts);
    if (s > best) best = s;
  }
  return best;
}

function isStrongMatch(wantedTitle, candidateTitle, opts = {}, threshold = 50) {
  return scoreTitleMatch(wantedTitle, candidateTitle, opts) >= threshold;
}

function pickBestMatch(candidates, wantedTitle, getTitle, opts = {}, threshold = 48) {
  let best = null;
  let bestScore = 0;
  for (const cand of candidates || []) {
    const candTitle = typeof getTitle === "function" ? getTitle(cand) : cand?.title || cand?.name || "";
    const extraOpts = {
      ...opts,
      candYear: cand?.year || extractYear(candTitle),
      candType: cand?.type || undefined,
      candSeason: cand?.season || undefined
    };
    const score = scoreTitleMatch(wantedTitle, candTitle, extraOpts);
    if (score > bestScore) {
      bestScore = score;
      best = { item: cand, score, matchedTitle: candTitle };
    }
  }
  return best && best.score >= threshold ? best : null;
}

function rankMatches(candidates, wantedTitle, getTitle, opts = {}, threshold = 45, limit = 2) {
  const scored = [];
  for (const cand of candidates || []) {
    const candTitle = typeof getTitle === "function" ? getTitle(cand) : cand?.title || cand?.name || "";
    const extraOpts = {
      ...opts,
      candYear: cand?.year || extractYear(candTitle),
      candType: cand?.type || undefined,
      candSeason: cand?.season || undefined
    };
    const score = scoreTitleMatch(wantedTitle, candTitle, extraOpts);
    if (score >= threshold) {
      scored.push({ item: cand, score, matchedTitle: candTitle });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

function normalizeQuality(raw = "") {
  const s = String(raw || "").toLowerCase();
  if (s.includes("4320") || s.includes("8k")) return "8K";
  if (s.includes("2160") || s.includes("4k") || s.includes("uhd")) return "4K";
  if (s.includes("1440") || s.includes("2k")) return "2K (1440p)";
  if (s.includes("1080") || s.includes("fhd")) return "1080p";
  if (s.includes("720") || s.includes(" hd")) return "720p";
  if (s.includes("480") || s.includes("sd")) return "480p";
  if (s.includes("360")) return "360p";
  return "HD";
}

function qualityScore(q = "") {
  const s = String(q || "").toLowerCase();
  if (s.includes("4320") || s.includes("8k")) return 500;
  if (s.includes("2160") || s.includes("4k")) return 400;
  if (s.includes("1440") || s.includes("2k")) return 300;
  if (s.includes("1080")) return 200;
  if (s.includes("720")) return 100;
  if (s.includes("auto") || s.includes("hd")) return 80;
  if (s.includes("480")) return 50;
  if (s.includes("360")) return 30;
  return 60;
}

function shortLangTag(raw = "") {
  const v = String(raw || "").trim().toLowerCase();
  if (!v || v === "original" || v === "audio" || v === "unknown") return "";
  if (v.includes("hindi") || v === "hi" || v === "hin") return "HI";
  if (v.includes("english") || v === "en" || v === "eng") return "EN";
  if (v.includes("tamil") || v === "ta" || v === "tam") return "TA";
  if (v.includes("telugu") || v === "te" || v === "tel") return "TE";
  if (v.includes("malayalam") || v === "ml" || v === "mal") return "ML";
  if (v.includes("kannada") || v === "kn" || v === "kan") return "KN";
  if (v.includes("bengali") || v.includes("bangla") || v === "bn" || v === "ben") return "BN";
  if (v.includes("punjabi") || v === "pa") return "PA";
  if (v.includes("korean") || v === "ko" || v === "kor") return "KO";
  if (v.includes("chinese") || v.includes("mandarin") || v === "zh") return "ZH";
  if (v.includes("japanese") || v === "ja" || v === "jp" || v === "jpn") return "JA";
  if (v.includes("turkish") || v === "tr") return "TR";
  if (v.includes("spanish") || v === "es") return "ES";
  if (v.includes("french") || v === "fr") return "FR";
  if (v.includes("multi") || v.includes("dual")) return "MULTI";
  return v.length <= 5 ? v.toUpperCase() : v.slice(0, 3).toUpperCase();
}

function buildSearchQueries(title = "", altTitles = []) {
  const rawList = [title, ...(Array.isArray(altTitles) ? altTitles : [])];
  const out = [];
  for (const r of rawList) {
    const raw = String(r || "").trim();
    if (!raw) continue;
    const clean = cleanTitleText(raw);
    const noColon = raw.replace(/[:|–—-]+/g, " ").replace(/\s+/g, " ").trim();
    const beforeColon = raw.split(":")[0].trim();
    for (const q of [raw, clean, noColon, beforeColon]) {
      if (q && q.length >= 2 && !out.includes(q)) out.push(q);
    }
  }
  return out;
}

module.exports = {
  cleanTitleText,
  slugToTitleAndYear,
  tokenize,
  extractYear,
  extractSeasonFromText,
  extractEpisodeFromText,
  extractSequelNumber,
  matchesEpisode,
  scoreTitleMatch,
  isStrongMatch,
  pickBestMatch,
  rankMatches,
  normalizeQuality,
  qualityScore,
  shortLangTag,
  buildSearchQueries
};
