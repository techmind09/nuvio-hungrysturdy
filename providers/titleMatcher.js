function scoreSinglePair(wantedRaw, candRaw, opts = {}) {
  const wantedTitle = String(wantedRaw || "").trim();
  const candTitle = String(candRaw || "").trim();
  if (!wantedTitle || !candTitle) return 0;

  const wClean = cleanTitleText(wantedTitle) || wantedTitle;
  const cClean = cleanTitleText(candTitle) || candTitle;

  const wTokens = stripPartMarkers(tokenize(wClean));
  const cTokens = stripPartMarkers(tokenize(cClean));
  const wCompact = compact(wTokens);
  const cCompact = compact(cTokens);
  if (!wCompact || !cCompact) return 0;

  // 1. Exact normalized title match only
  let score = 0;
  if (cCompact === wCompact) {
    score = 100;
  } else {
    const wSet = new Set(stripPartMarkers(tokenize(wClean, { dropStopWords: true })));
    const cSet = new Set(stripPartMarkers(tokenize(cClean, { dropStopWords: true })));
    if (!wSet.size || !cSet.size) return 0;

    let inter = 0;
    for (const t of wSet) if (cSet.has(t)) inter++;

    // Block partial substring / wrong-movie hits like "Scene" vs "Behind the Scenes"
    // and "Ramayana: Rise of a Legend" vs "Ramayana: The Legend of Prince Rama"
    const coverageW = inter / wSet.size;
    const coverageC = inter / cSet.size;
    const jaccard = inter / (wSet.size + cSet.size - inter);

    if (coverageW < 0.85 || coverageC < 0.75) return 0;
    score = Math.round(jaccard * 95);
  }

  // 2. Strict sequel / part number guard ("Pushpa 2" != "Pushpa")
  if (extractSequelNumber(wClean) !== extractSequelNumber(cClean)) {
    return 0;
  }

  // 3. Strict year check (if both years are known, difference > 1 year = reject)
  const targetYear = Number(opts.year) || extractYear(wantedTitle);
  const candYear = Number(opts.candYear) || extractYear(candTitle);
  if (targetYear > 1900 && candYear > 1900) {
    const diff = Math.abs(targetYear - candYear);
    if (diff === 0) score = Math.min(100, score + 10);
    else if (diff > 1) return 0;
  }

  // 4. Strict media type check
  if (opts.type && opts.candType && opts.type !== opts.candType) {
    return 0;
  }

  // 5. Series season check
  if (opts.type === "series" && Number(opts.season) > 0) {
    const candSe = Number(opts.candSeason) || extractSeasonFromText(candTitle);
    if (candSe > 0 && candSe !== Number(opts.season)) return 0;
  }

  return Math.max(0, Math.round(score));
}

function pickBestMatch(candidates, wantedTitle, getTitle, opts = {}, threshold = 80) {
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

function rankMatches(candidates, wantedTitle, getTitle, opts = {}, threshold = 80, limit = 2) {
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

