const NUM_WORD_MAP = {
  one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  i: "1", ii: "2", iii: "3", iv: "4", v: "5",
  vi: "6", vii: "7", viii: "8", ix: "9", x: "10"
};

const STOP_WORDS = new Set([
  "the", "a", "an", "of", "and", "in", "on", "to", "for", "at", "by", "from", "with"
]);

const NOISE_PHRASE_RE =
  /\b(?:hindi\s*dubbed|bangla\s*dubbed|bengali\s*dubbed|tamil\s*dubbed|telugu\s*dubbed|malayalam\s*dubbed|kannada\s*dubbed|english\s*dubbed|dual\s*audio|multi\s*audio|hin\s*eng|hindi\s*org|esubs?|msubs?|web[- ]?dl|web[- ]?rip|hdrip|bluray|blu[- ]?ray|dvdrip|hdts|hdcam|camrip|predvd|hevc|x264|x265|h\.?264|h\.?265|10bit|60fps|4k|uhd|fhd|2160p|1440p|1080p|720p|480p|360p|hdr10\+?|hdr|dolby|atmos|ddp?5\.?1|aac|ac3|full\s*movie|full\s*series|watch\s*online|download|all\s*episodes?|complete\s*series|complete\s*season|hq\s*dub|uncut|unrated|extended|remastered|nf|amzn|dsnp|jiocinema|hotstar|zee5|sonyliv|mx\s*player|china\s*short\s*drama|korean\s*drama|chinese\s*drama|japanese\s*drama|thai\s*drama|turkish\s*drama|short\s*drama\s*series)\b/gi;

const TRAILING_TAG_RE =
  /\b(?:hindi|hinglish|tamil|telugu|malayalam|kannada|bengali|bangla|punjabi|marathi|gujarati|english|korean|chinese|japanese|thai|turkish|south|indian|dubbed|dub|org|hq|hd|sd|mp4|mkv|avi|sub|eng|hin|tam|tel|mal|kan|ben|multi|dual)\b/gi;

const SERVER_PROFILES = {
  id_first: { threshold: 0, minCovW: 0, minCovC: 0, strictYear: false, allowSubstring: true },
  anime:    { threshold: 65, minCovW: 0.6, minCovC: 0.5, strictYear: false, allowSubstring: true },
  drama:    { threshold: 65, minCovW: 0.6, minCovC: 0.5, strictYear: false, allowSubstring: true },
  mirror:   { threshold: 70, minCovW: 0.6, minCovC: 0.55, strictYear: true, allowSubstring: false },
  youtube:  { threshold: 85, minCovW: 0.85, minCovC: 0.75, strictYear: true, allowSubstring: false }
};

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
    return { start: parseInt(range[1], 10), end: parseInt(range[2], 10), season: 0 };
  }
  const seEp = s.match(/\bs0*(\d{1,2})[\s._-]*e0*(\d{1,3})\b/i);
  if (seEp?.[1] && seEp?.[2]) {
    return { season: parseInt(seEp[1], 10), start: parseInt(seEp[2], 10), end: parseInt(seEp[2], 10) };
  }
  const single = s.match(/\b(?:episode|ep\.?|e)[\s._-]*0*(\d{1,3})\b/i);
  if (single?.[1]) {
    return { start: parseInt(single[1], 10), end: parseInt(single[1], 10), season: 0 };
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
  const s1 = String(raw || "")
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

  if (!s1) return "";
  const s2 = s1
    .replace(TRAILING_TAG_RE, " ")
    .replace(/\s+/g, " ")
    .replace(/^[ :|–—-]+|[ :|–—-]+$/g, "")
    .trim();
  return s2.length >= 2 ? s2 : s1;
}

function tokenize(raw = "", { dropStopWords = false } = {}) {
  const base = cleanTitleText(raw)
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  if (!base) return [];
  const toks = base.split(/\s+/).filter(Boolean).map((t) => NUM_WORD_MAP[t] || t);
  if (!dropStopWords) return toks;
  const filtered = toks.filter((t) => !STOP_WORDS.has(t));
  return filtered.length ? filtered : toks;
}

function stripPartMarkers(tokens) {
  return tokens.filter((t) => t !== "part" && t !== "chapter" && t !== "vol" && t !== "volume" && t !== "1");
}

function extractSequelNumber(raw = "") {
  const cleaned = cleanTitleText(raw).toLowerCase();
  const partMatch = cleaned.match(/\b(?:part|chapter|vol|volume)\s*([1-9]|1[0-9]|one|two|three|four|five|six|seven|eight|nine|ten|i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/i);
  if (partMatch?.[1]) {
    const n = NUM_WORD_MAP[partMatch[1].toLowerCase()] || partMatch[1];
    return n === "1" ? "" : n;
  }
  const toks = tokenize(cleaned);
  if (toks.length >= 2) {
    const last = toks[toks.length - 1];
    if (/^[2-9]$|^1[0-9]$/.test(last)) return last;
    if (toks.length >= 3 && /^[2-9]$|^1[0-9]$/.test(toks[1]) && !/^(?:19|20)\d{2}$/.test(toks[1])) {
      return toks[1];
    }
  }
  return "";
}

function scoreForServer(profileKey, wantedRaw, candRaw, opts = {}) {
  const prof = SERVER_PROFILES[profileKey] || SERVER_PROFILES.mirror;
  if (profileKey === "id_first") return 100;

  const names = [wantedRaw, ...(Array.isArray(opts.altTitles) ? opts.altTitles : [])].filter(Boolean);
  const cClean = cleanTitleText(candRaw) || String(candRaw || "").trim();
  const cCompact = stripPartMarkers(tokenize(cClean)).join("");
  if (!cCompact) return 0;

  const cSeq = extractSequelNumber(cClean);
  const cSet = new Set(stripPartMarkers(tokenize(cClean, { dropStopWords: true })));
  const candYear = Number(opts.candYear) || extractYear(candRaw);
  const targetYear = Number(opts.year) || extractYear(wantedRaw);

  if (opts.type && opts.candType && opts.type !== opts.candType) return 0;
  if (prof.strictYear && targetYear > 1900 && candYear > 1900 && Math.abs(targetYear - candYear) > 1) return 0;

  let best = 0;
  for (const w of names) {
    const wClean = cleanTitleText(w) || String(w).trim();
    const wCompact = stripPartMarkers(tokenize(wClean)).join("");
    if (!wCompact) continue;

    const wSeq = extractSequelNumber(wClean);
    if (wSeq && cSeq && wSeq !== cSeq) continue;
    if (profileKey === "mirror" && !prof.allowSubstring && (wSeq || cSeq) && wSeq !== cSeq) continue;

    let score = 0;
    if (cCompact === wCompact) {
      score = 100;
    } else {
      const wSet = new Set(stripPartMarkers(tokenize(wClean, { dropStopWords: true })));
      if (!wSet.size || !cSet.size) continue;
      let inter = 0;
      for (const t of wSet) if (cSet.has(t)) inter++;
      const covW = inter / wSet.size;
      const covC = inter / cSet.size;
      const subOk = prof.allowSubstring && (cCompact.includes(wCompact) || wCompact.includes(cCompact));
      if (!subOk && (covW < prof.minCovW || covC < prof.minCovC)) continue;
      const jac = inter / (wSet.size + cSet.size - inter);
      score = subOk ? Math.max(72, Math.round(jac * 95)) : Math.round(jac * 95);
    }

    if (targetYear > 1900 && candYear > 1900) {
      const diff = Math.abs(targetYear - candYear);
      if (diff === 0) score = Math.min(100, score + 10);
      else if (diff > 1 && prof.strictYear) continue;
    }

    if (opts.type === "series" && Number(opts.season) > 0) {
      const candSe = Number(opts.candSeason) || extractSeasonFromText(candRaw);
      if (candSe > 0 && candSe !== Number(opts.season)) score -= 20;
    }

    if (score > best) best = score;
  }

  return best >= prof.threshold ? best : 0;
}

function pickBestMatchForServer(profileKey, candidates, wantedTitle, getTitle, opts = {}) {
  const prof = SERVER_PROFILES[profileKey] || SERVER_PROFILES.mirror;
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
    const score = scoreForServer(profileKey, wantedTitle, candTitle, extraOpts);
    if (score > bestScore) {
      bestScore = score;
      best = { item: cand, score, matchedTitle: candTitle };
    }
  }
  return best && best.score >= prof.threshold ? best : null;
}

function rankMatchesForServer(profileKey, candidates, wantedTitle, getTitle, opts = {}, limit = 2) {
  const prof = SERVER_PROFILES[profileKey] || SERVER_PROFILES.mirror;
  const scored = [];
  for (const cand of candidates || []) {
    const candTitle = typeof getTitle === "function" ? getTitle(cand) : cand?.title || cand?.name || "";
    const extraOpts = {
      ...opts,
      candYear: cand?.year || extractYear(candTitle),
      candType: cand?.type || undefined,
      candSeason: cand?.season || undefined
    };
    const score = scoreForServer(profileKey, wantedTitle, candTitle, extraOpts);
    if (score >= prof.threshold) {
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
  if (s.includes("1440") || s.includes("2k")) return "1440p";
  if (s.includes("1080") || s.includes("fhd")) return "1080p";
  if (s.includes("720") || s.includes(" hd")) return "720p";
  if (s.includes("480") || s.includes("sd")) return "480p";
  if (s.includes("360")) return "360p";
  return "HD";
}

function qualityScore(q = "") {
  const s = String(q || "").toLowerCase();
  if (s.includes("8k") || s.includes("4320")) return 500;
  if (s.includes("4k") || s.includes("2160")) return 400;
  if (s.includes("1440") || s.includes("2k")) return 300;
  if (s.includes("1080")) return 200;
  if (s.includes("720")) return 100;
  if (s.includes("auto") || s.includes("hd")) return 80;
  if (s.includes("480")) return 50;
  if (s.includes("360")) return 30;
  return 60;
}

module.exports = {
  SERVER_PROFILES,
  cleanTitleText,
  tokenize,
  extractYear,
  extractSeasonFromText,
  extractEpisodeFromText,
  extractSequelNumber,
  matchesEpisode,
  scoreForServer,
  pickBestMatchForServer,
  rankMatchesForServer,
  normalizeQuality,
  qualityScore
};

