/**
 * Pure domain logic: grading (with 3 errata modes), filtering, mock exams, cloze parsing, and search.
 */

export function normalizeChoice(choice) {
  if (Array.isArray(choice)) {
    return Array.from(new Set(choice.map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-D]$/.test(c))))
      .sort()
      .join("");
  }
  return Array.from(new Set(String(choice || "").toUpperCase().replace(/[^A-D]/g, "").split("")))
    .sort()
    .join("");
}

/**
 * Grade a single or multi-choice question under one of 3 grading modes:
 * - "dual" (default): accepts either officialAnswer or recommendedAnswer on errata items
 * - "official": strictly matches officialAnswer
 * - "textbook": strictly matches recommendedAnswer
 */
export function gradeObjectiveAnswer(question, userChoice, gradingMode = "dual") {
  const normalizedChoice = normalizeChoice(userChoice);
  const official = normalizeChoice(question.officialAnswer);
  const recommended = normalizeChoice(question.recommendedAnswer || question.officialAnswer);
  const hasErrata = Boolean(question.errata) && official !== recommended;

  let isCorrect = false;
  let isTextbookOnlyMatch = false;
  let isOfficialOnlyMatch = false;

  if (gradingMode === "official") {
    isCorrect = normalizedChoice === official;
  } else if (gradingMode === "textbook") {
    isCorrect = normalizedChoice === recommended;
  } else {
    if (normalizedChoice === official && normalizedChoice === recommended) {
      isCorrect = true;
    } else if (hasErrata && normalizedChoice === recommended) {
      isCorrect = true;
      isTextbookOnlyMatch = true;
    } else if (hasErrata && normalizedChoice === official) {
      isCorrect = true;
      isOfficialOnlyMatch = true;
    }
  }

  const targetForDiff = gradingMode === "official" ? official : recommended;
  const pickedSet = new Set(normalizedChoice.split(""));
  const targetSet = new Set(targetForDiff.split(""));

  const missed = [...targetSet].filter((c) => !pickedSet.has(c)).sort();
  const wrongPicked = [...pickedSet].filter((c) => !targetSet.has(c)).sort();

  return {
    normalizedChoice,
    official,
    recommended,
    hasErrata,
    isCorrect,
    isTextbookOnlyMatch,
    isOfficialOnlyMatch,
    missed,
    wrongPicked,
  };
}

/**
 * Decide whether answering a question should auto-advance to the next question or stay to show explanation.
 * Applies to both single-choice and multi-choice questions.
 */
export function decideAutoAdvance(question, gradeResult, settings = {}, hasNext = false) {
  if (settings.reciteMode) {
    return { shouldAdvance: false, showExplanation: true, reason: "recite" };
  }
  if (!settings.autoAdvance) {
    return { shouldAdvance: false, showExplanation: true, reason: "disabled" };
  }
  if (!gradeResult?.isCorrect) {
    return { shouldAdvance: false, showExplanation: true, reason: "wrong" };
  }
  if (question?.errata) {
    return { shouldAdvance: false, showExplanation: true, reason: "errata" };
  }
  if (!hasNext) {
    return { shouldAdvance: false, showExplanation: true, reason: "last" };
  }
  return { shouldAdvance: true, showExplanation: false, reason: "correct" };
}

export function matchesTermScope(item, termScope = "all") {
  if (termScope === "fall") {
    return item?.inFall2026 !== false;
  }
  if (termScope === "fall_new") {
    return item?.revision === "added";
  }
  return true;
}

export function filterQuestions(questions, filters = {}, progress = {}) {
  const answers = progress.answers || {};
  const wrongIds = progress.wrongIds || {};
  const bookmarks = progress.bookmarks || {};
  const termScope = filters.termScope || "all";

  return questions.filter((q) => {
    if (!matchesTermScope(q, termScope)) return false;
    // In "仅练26秋新增" scope, keep every newly added question visible even if dedup is enabled
    if (filters.dedup && termScope !== "fall_new" && q.isPrimary === false) return false;
    if (filters.topicId && Number(q.topicId) !== Number(filters.topicId)) return false;
    if (filters.principleId && !(q.principleIds || []).includes(Number(filters.principleId))) return false;

    const st = filters.status || "all";
    if (st === "unanswered" && answers[q.id]) return false;
    if (st === "wrong" && !wrongIds[q.id]) return false;
    if (st === "bookmarked" && !bookmarks[q.id]) return false;
    if (st === "errata" && !q.errata) return false;
    if (st === "answered" && !answers[q.id]) return false;
    return true;
  });
}

function shuffleCopy(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildMockExam(
  { singles, multis, essays },
  {
    singleCount = 9,
    multiCount = 8,
    essayCount = 2,
    durationMinutes = 50,
    weights = { single: 2, multi: 4, essay: 25 },
    dedup = true,
    preferHotspotEssays = true,
    wrongOnly = false,
    wrongIds = {},
    termScope = "all",
  } = {}
) {
  let sPool = singles.filter((q) => matchesTermScope(q, termScope));
  let mPool = multis.filter((q) => matchesTermScope(q, termScope));
  let ePool = essays.filter((e) => matchesTermScope(e, termScope));
  if (dedup && termScope !== "fall_new") {
    sPool = sPool.filter((q) => q.isPrimary !== false);
    mPool = mPool.filter((q) => q.isPrimary !== false);
  }

  if (wrongOnly) {
    const sw = sPool.filter((q) => wrongIds[q.id]);
    const mw = mPool.filter((q) => wrongIds[q.id]);
    if (sw.length > 0) sPool = sw;
    if (mw.length > 0) mPool = mw;
  }

  const pickedSingles = shuffleCopy(sPool).slice(0, Math.min(singleCount, sPool.length));
  const pickedMultis = shuffleCopy(mPool).slice(0, Math.min(multiCount, mPool.length));

  let pickedEssays = [];
  if (essayCount > 0 && ePool.length > 0) {
    if (preferHotspotEssays) {
      const hot = shuffleCopy(ePool.filter((e) => e.isRecentHotspot));
      const rest = shuffleCopy(ePool.filter((e) => !e.isRecentHotspot));
      pickedEssays = [...hot, ...rest].slice(0, Math.min(essayCount, ePool.length));
    } else {
      pickedEssays = shuffleCopy(ePool).slice(0, Math.min(essayCount, ePool.length));
    }
  }

  return {
    createdAt: Date.now(),
    singles: pickedSingles,
    multis: pickedMultis,
    essays: pickedEssays,
    durationSec: durationMinutes * 60,
    weights: {
      single: weights.single ?? 2,
      multi: weights.multi ?? 4,
      essay: weights.essay ?? 25,
    },
  };
}

export function scoreMockExam(exam, userAnswers = {}, essaySelfScores = {}, gradingMode = "dual") {
  const wSingle = exam.weights?.single ?? 2;
  const wMulti = exam.weights?.multi ?? 4;
  const wEssay = exam.weights?.essay ?? 25;

  let singleCorrect = 0;
  let multiCorrect = 0;
  const wrongObjectiveIds = [];
  const details = {};

  for (const q of exam.singles) {
    const ans = userAnswers[q.id] || "";
    const g = gradeObjectiveAnswer(q, ans, gradingMode);
    details[q.id] = g;
    if (g.isCorrect) singleCorrect += 1;
    else wrongObjectiveIds.push(q.id);
  }

  for (const q of exam.multis) {
    const ans = userAnswers[q.id] || "";
    const g = gradeObjectiveAnswer(q, ans, gradingMode);
    details[q.id] = g;
    if (g.isCorrect) multiCorrect += 1;
    else wrongObjectiveIds.push(q.id);
  }

  let essayScore = 0;
  for (const e of exam.essays) {
    const raw = Number(essaySelfScores[e.id] ?? 0);
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(wEssay, Math.round(raw * 10) / 10)) : 0;
    essayScore += clamped;
  }

  const singleScore = singleCorrect * wSingle;
  const multiScore = multiCorrect * wMulti;
  const objectiveScore = singleScore + multiScore;
  const maxObjective = exam.singles.length * wSingle + exam.multis.length * wMulti;
  const maxEssay = exam.essays.length * wEssay;
  const maxScore = maxObjective + maxEssay;
  const totalScore = Math.round((objectiveScore + essayScore) * 10) / 10;

  return {
    singleCorrect,
    singleTotal: exam.singles.length,
    singleScore,
    multiCorrect,
    multiTotal: exam.multis.length,
    multiScore,
    objectiveScore,
    maxObjective,
    essayScore: Math.round(essayScore * 10) / 10,
    maxEssay,
    totalScore,
    maxScore,
    wrongObjectiveIds,
    details,
  };
}

export function renderClozeSegments(text) {
  const segments = [];
  const str = String(text || "");
  const re = /\{\{([^{}]+)\}\}/g;
  let lastIdx = 0;
  let clozeIdx = 0;
  let match;
  while ((match = re.exec(str)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ type: "text", value: str.slice(lastIdx, match.index) });
    }
    segments.push({ type: "cloze", value: match[1], index: clozeIdx++ });
    lastIdx = re.lastIndex;
  }
  if (lastIdx < str.length) {
    segments.push({ type: "text", value: str.slice(lastIdx) });
  }
  return segments;
}

export function globalSearch(dataset, rawQuery, limitPerGroup = 12) {
  const q = String(rawQuery || "").trim();
  if (!q) {
    return { singles: [], multis: [], essays: [], topics: [], principles: [] };
  }
  const lower = q.toLowerCase();

  // Direct ID shortcuts: 单选91 / S91 / 多选183 / M183 / 材料100 / E100 / 原理5
  const singleNumMatch = q.match(/^(?:单选|s)\s*#?(\d+)$/i);
  const multiNumMatch = q.match(/^(?:多选|m)\s*#?(\d+)$/i);
  const essayNumMatch = q.match(/^(?:材料|大题|e)\s*#?(\d+)$/i);
  const princNumMatch = q.match(/^(?:原理|p)\s*#?(\d+)$/i);

  const matchText = (txt) => String(txt || "").toLowerCase().includes(lower);

  const singles = singleNumMatch
    ? (dataset.singles || []).filter((x) => x.num === Number(singleNumMatch[1]))
    : (dataset.singles || [])
        .filter(
          (x) =>
            matchText(x.stem) ||
            Object.values(x.options || {}).some(matchText) ||
            matchText(x.explanation?.basis) ||
            String(x.num) === q
        )
        .slice(0, limitPerGroup);

  const multis = multiNumMatch
    ? (dataset.multis || []).filter((x) => x.num === Number(multiNumMatch[1]))
    : (dataset.multis || [])
        .filter(
          (x) =>
            matchText(x.stem) ||
            Object.values(x.options || {}).some(matchText) ||
            matchText(x.explanation?.basis) ||
            String(x.num) === q
        )
        .slice(0, limitPerGroup);

  const essays = essayNumMatch
    ? (dataset.essays || []).filter((x) => x.num === Number(essayNumMatch[1]))
    : (dataset.essays || [])
        .filter(
          (x) =>
            matchText(x.title) ||
            matchText(x.hotspotTag) ||
            (x.materials || []).some((m) => matchText(m.text)) ||
            (x.subQuestions || []).some((sq) => matchText(sq.question) || matchText(sq.principleHint)) ||
            String(x.num) === q
        )
        .slice(0, limitPerGroup);

  const principles = princNumMatch
    ? (dataset.knowledge?.principles || []).filter((p) => p.id === Number(princNumMatch[1]))
    : (dataset.knowledge?.principles || [])
        .filter((p) => matchText(p.title) || matchText(p.principleText) || matchText(p.methodology))
        .slice(0, limitPerGroup);

  const topics = (dataset.knowledge?.topics || [])
    .filter(
      (t) =>
        matchText(t.title) ||
        matchText(t.summary) ||
        (t.items || []).some((it) => matchText(it.heading) || (it.points || []).some(matchText))
    )
    .slice(0, limitPerGroup);

  return { singles, multis, essays, topics, principles };
}
