import test from "node:test";
import assert from "node:assert/strict";
import {
  gradeObjectiveAnswer,
  filterQuestions,
  buildMockExam,
  scoreMockExam,
  renderClozeSegments,
  globalSearch,
  decideAutoAdvance,
} from "../js/engine.js";
import { createStore } from "../js/store.js";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("gradeObjectiveAnswer supports dual/official/textbook modes on errata single choice", () => {
  const qErr = {
    id: "S91",
    type: "single",
    officialAnswer: "B",
    recommendedAnswer: "D",
    errata: "原题库标 B，按 2023 版教材应为 D。",
  };

  // Dual inclusive mode (default)
  const rDualRec = gradeObjectiveAnswer(qErr, "D", "dual");
  assert.equal(rDualRec.isCorrect, true);
  assert.equal(rDualRec.isTextbookOnlyMatch, true);

  const rDualOff = gradeObjectiveAnswer(qErr, "B", "dual");
  assert.equal(rDualOff.isCorrect, true);
  assert.equal(rDualOff.isOfficialOnlyMatch, true);

  assert.equal(gradeObjectiveAnswer(qErr, "A", "dual").isCorrect, false);

  // Strict official mode
  assert.equal(gradeObjectiveAnswer(qErr, "B", "official").isCorrect, true);
  assert.equal(gradeObjectiveAnswer(qErr, "D", "official").isCorrect, false);

  // Strict textbook mode
  assert.equal(gradeObjectiveAnswer(qErr, "D", "textbook").isCorrect, true);
  assert.equal(gradeObjectiveAnswer(qErr, "B", "textbook").isCorrect, false);
});

test("gradeObjectiveAnswer grades multi-choice all-or-nothing with missing/wrong details", () => {
  const qMulti = {
    id: "M10",
    type: "multi",
    officialAnswer: "ABCD",
    recommendedAnswer: "ABCD",
    errata: null,
  };
  const partial = gradeObjectiveAnswer(qMulti, ["A", "B"], "dual");
  assert.equal(partial.isCorrect, false);
  assert.deepEqual(partial.missed, ["C", "D"]);
  assert.deepEqual(partial.wrongPicked, []);

  const extra = gradeObjectiveAnswer(
    { id: "M11", type: "multi", officialAnswer: "AC", recommendedAnswer: "AC", errata: null },
    ["A", "B", "C"],
    "dual"
  );
  assert.equal(extra.isCorrect, false);
  assert.deepEqual(extra.wrongPicked, ["B"]);
  assert.deepEqual(extra.missed, []);

  const exact = gradeObjectiveAnswer(qMulti, ["D", "A", "C", "B"], "dual");
  assert.equal(exact.isCorrect, true);
  assert.equal(exact.normalizedChoice, "ABCD");
});

test("filterQuestions respects dedup, topic, principle, errata, wrong, unanswered, and bookmark filters", () => {
  const qs = [
    { id: "S1", num: 1, type: "single", topicId: 1, principleIds: [], isPrimary: true, errata: null },
    { id: "S2", num: 2, type: "single", topicId: 4, principleIds: [1], isPrimary: true, errata: "勘误" },
    { id: "S3", num: 3, type: "single", topicId: 4, principleIds: [1], isPrimary: false, errata: null },
  ];
  const progress = {
    answers: { S1: { choice: "A", isCorrect: false } },
    bookmarks: { S2: true },
    wrongIds: { S1: true },
  };

  assert.deepEqual(filterQuestions(qs, { dedup: true }, progress).map((q) => q.id), ["S1", "S2"]);
  assert.deepEqual(filterQuestions(qs, { dedup: false }, progress).map((q) => q.id), ["S1", "S2", "S3"]);
  assert.deepEqual(filterQuestions(qs, { dedup: false, topicId: 4 }, progress).map((q) => q.id), ["S2", "S3"]);
  assert.deepEqual(filterQuestions(qs, { dedup: false, status: "errata" }, progress).map((q) => q.id), ["S2"]);
  assert.deepEqual(filterQuestions(qs, { dedup: false, status: "wrong" }, progress).map((q) => q.id), ["S1"]);
  assert.deepEqual(filterQuestions(qs, { dedup: false, status: "bookmarked" }, progress).map((q) => q.id), ["S2"]);
  assert.deepEqual(filterQuestions(qs, { dedup: false, status: "unanswered" }, progress).map((q) => q.id), ["S2", "S3"]);
});

test("buildMockExam and scoreMockExam compute exact real-exam 100-point split (9x2 + 8x4 + 2x25, 50min)", () => {
  const singles = Array.from({ length: 40 }, (_, i) => ({
    id: `S${i + 1}`,
    num: i + 1,
    type: "single",
    isPrimary: true,
    officialAnswer: "A",
    recommendedAnswer: "A",
    errata: null,
  }));
  const multis = Array.from({ length: 30 }, (_, i) => ({
    id: `M${i + 1}`,
    num: i + 1,
    type: "multi",
    isPrimary: true,
    officialAnswer: "AB",
    recommendedAnswer: "AB",
    errata: null,
  }));
  const essays = Array.from({ length: 10 }, (_, i) => ({
    id: `E${i + 1}`,
    num: i + 1,
    isRecentHotspot: i >= 7,
    subQuestions: [
      { keyPoints: ["点1", "点2", "点3"] },
      { keyPoints: ["点4", "点5"] },
    ],
  }));

  const exam = buildMockExam({ singles, multis, essays });
  assert.equal(exam.singles.length, 9);
  assert.equal(exam.multis.length, 8);
  assert.equal(exam.essays.length, 2);
  assert.equal(exam.durationSec, 50 * 60);
  assert.deepEqual(exam.weights, { single: 2, multi: 4, essay: 25 });

  // Answer 6 singles right (12 pts), 5 multis right (20 pts), essay self-eval 20 + 18 = 38 pts -> total 70 / 100
  const userAnswers = {};
  exam.singles.forEach((q, idx) => { userAnswers[q.id] = idx < 6 ? "A" : "B"; });
  exam.multis.forEach((q, idx) => { userAnswers[q.id] = idx < 5 ? "AB" : "A"; });
  const essayScores = { [exam.essays[0].id]: 20, [exam.essays[1].id]: 18 };

  const result = scoreMockExam(exam, userAnswers, essayScores, "dual");
  assert.equal(result.singleScore, 12);
  assert.equal(result.multiScore, 20);
  assert.equal(result.objectiveScore, 32);
  assert.equal(result.essayScore, 38);
  assert.equal(result.totalScore, 70);
  assert.equal(result.maxScore, 100);
  assert.equal(result.wrongObjectiveIds.length, 6);
});

test("renderClozeSegments splits {{keyword}} tokens cleanly without losing text", () => {
  const segs = renderClozeSegments("世界统一于{{物质性}}，坚持{{一切从实际出发}}。");
  assert.deepEqual(segs, [
    { type: "text", value: "世界统一于" },
    { type: "cloze", value: "物质性", index: 0 },
    { type: "text", value: "，坚持" },
    { type: "cloze", value: "一切从实际出发", index: 1 },
    { type: "text", value: "。" },
  ]);
});

test("globalSearch matches question numbers like 单选91 and Chinese keywords across all collections", () => {
  const dataset = {
    singles: [{ id: "S91", num: 91, stem: "作为中国共产党的指导思想", options: { A: "甲", B: "乙", C: "丙", D: "丁" }, explanation: { basis: "教材", options: "排错" } }],
    multis: [{ id: "M10", num: 10, stem: "改革的性质", options: { A: "自我完善", B: "乙", C: "丙", D: "丁" }, explanation: { basis: "改革", options: "" } }],
    essays: [{ id: "E100", num: 100, title: "人工智能发展与监管", materials: [{ label: "材料", text: "人工智能" }], subQuestions: [{ question: "为何监管" }] }],
    knowledge: {
      topics: [{ id: 1, code: "专题一", title: "马克思主义", items: [{ num: "1", heading: "来源", points: ["德国古典哲学"] }] }],
      principles: [{ id: 1, title: "世界的物质统一性原理", principleText: "物质性", methodology: "实事求是" }],
    },
  };
  const byNum = globalSearch(dataset, "单选91");
  assert.equal(byNum.singles.length, 1);
  assert.equal(byNum.singles[0].id, "S91");

  const byKw = globalSearch(dataset, "人工智能");
  assert.equal(byKw.essays.length, 1);
  assert.equal(byKw.essays[0].id, "E100");
});

test("store handles corrupted localStorage gracefully and supports JSON export/import", () => {
  const storage = makeMemoryStorage();
  storage.setItem("marxism_review_state_v1", "{bad json!!");
  const store = createStore(storage);
  assert.equal(store.getState().settings.gradingMode, "dual");

  store.recordAnswer("S1", "A", false);
  store.toggleBookmark("S1");
  store.setEssayStatus("E1", "mastered");
  assert.equal(store.getState().wrongIds["S1"], true);
  assert.equal(store.getState().bookmarks["S1"], true);
  assert.equal(store.getState().essayStatus["E1"], "mastered");

  const exported = store.exportJSON();
  const store2 = createStore(makeMemoryStorage());
  assert.equal(store2.importJSON("{invalid"), false);
  assert.equal(store2.importJSON(exported), true);
  assert.equal(store2.getState().bookmarks["S1"], true);
  assert.equal(store2.getState().essayStatus["E1"], "mastered");
});

test("store defaults disclaimerAck to false and persists acknowledgment", () => {
  const storage = makeMemoryStorage();
  const s1 = createStore(storage);
  assert.equal(s1.getState().settings.disclaimerAck, false);
  s1.updateSetting("disclaimerAck", true);
  const s2 = createStore(storage);
  assert.equal(s2.getState().settings.disclaimerAck, true);
});

test("store.clearAnswersByType resets selected type while keeping bookmarks and other types", () => {
  const storage = makeMemoryStorage();
  const st = createStore(storage);
  st.recordAnswer("S1", "A", false);
  st.recordAnswer("M1", "AB", false);
  st.toggleBookmark("S1");
  st.setEssayStatus("E1", "mastered");

  st.clearAnswersByType("single");
  assert.equal(st.getState().answers["S1"], undefined);
  assert.equal(st.getState().wrongIds["S1"], undefined);
  assert.equal(st.getState().answers["M1"].choice, "AB");
  assert.equal(st.getState().bookmarks["S1"], true);
  assert.equal(st.getState().essayStatus["E1"], "mastered");
});

test("store defaults autoAdvance to true and migrates v1 state to v2 preserving answers", () => {
  const fresh = createStore(makeMemoryStorage());
  assert.equal(fresh.getState().settings.autoAdvance, true);

  const legacyStorage = makeMemoryStorage();
  legacyStorage.setItem(
    "marxism_review_state_v1",
    JSON.stringify({
      version: 1,
      answers: { S1: { choice: "B", isCorrect: true, ts: 1 } },
      settings: { autoAdvance: false, theme: "dark" },
    })
  );
  const migrated = createStore(legacyStorage);
  assert.equal(migrated.getState().version, 2);
  assert.equal(migrated.getState().settings.autoAdvance, true);
  assert.equal(migrated.getState().settings.theme, "dark");
  assert.equal(migrated.getState().answers.S1.choice, "B");

  // Once on v2, explicitly disabling autoAdvance persists as false
  migrated.updateSetting("autoAdvance", false);
  const reloaded = createStore(legacyStorage);
  assert.equal(reloaded.getState().settings.autoAdvance, false);
});

test("decideAutoAdvance advances on correct single/multi, stays and explains on wrong/errata/last", () => {
  const qSingle = { id: "S1", type: "single", errata: null };
  const qMulti = { id: "M1", type: "multi", errata: null };
  const qErr = { id: "S91", type: "single", errata: "原题库勘误" };

  assert.deepEqual(
    decideAutoAdvance(qSingle, { isCorrect: true }, { autoAdvance: true, reciteMode: false }, true),
    { shouldAdvance: true, showExplanation: false, reason: "correct" }
  );
  assert.deepEqual(
    decideAutoAdvance(qMulti, { isCorrect: true }, { autoAdvance: true, reciteMode: false }, true),
    { shouldAdvance: true, showExplanation: false, reason: "correct" }
  );
  assert.deepEqual(
    decideAutoAdvance(qSingle, { isCorrect: false }, { autoAdvance: true, reciteMode: false }, true),
    { shouldAdvance: false, showExplanation: true, reason: "wrong" }
  );
  assert.deepEqual(
    decideAutoAdvance(qErr, { isCorrect: true }, { autoAdvance: true, reciteMode: false }, true),
    { shouldAdvance: false, showExplanation: true, reason: "errata" }
  );
  assert.deepEqual(
    decideAutoAdvance(qSingle, { isCorrect: true }, { autoAdvance: true, reciteMode: false }, false),
    { shouldAdvance: false, showExplanation: true, reason: "last" }
  );
  assert.deepEqual(
    decideAutoAdvance(qSingle, { isCorrect: true }, { autoAdvance: false, reciteMode: false }, true),
    { shouldAdvance: false, showExplanation: true, reason: "disabled" }
  );
});

test("filterQuestions and buildMockExam support termScope (all, fall, fall_new) with added/removed tags", () => {
  const qs = [
    { id: "S1", num: 1, type: "single", topicId: 1, principleIds: [], isPrimary: true, errata: null, revision: "common", inFall2026: true, officialAnswer: "A", recommendedAnswer: "A" },
    { id: "S2", num: 2, type: "single", topicId: 1, principleIds: [], isPrimary: true, errata: null, revision: "removed", inFall2026: false, officialAnswer: "A", recommendedAnswer: "A" },
    { id: "S3", num: 3, type: "single", topicId: 1, principleIds: [], isPrimary: true, errata: null, revision: "added", inFall2026: true, officialAnswer: "B", recommendedAnswer: "B" },
    { id: "S4", num: 4, type: "single", topicId: 1, principleIds: [], isPrimary: false, errata: null, revision: "added", inFall2026: true, officialAnswer: "B", recommendedAnswer: "B" },
  ];

  // "all": includes common, removed, and added (respecting dedup)
  assert.deepEqual(filterQuestions(qs, { dedup: false, termScope: "all" }).map((q) => q.id), ["S1", "S2", "S3", "S4"]);
  // "fall": excludes removed questions (inFall2026 === false)
  assert.deepEqual(filterQuestions(qs, { dedup: false, termScope: "fall" }).map((q) => q.id), ["S1", "S3", "S4"]);
  // "fall_new": includes only newly added Fall 2026 questions (never hides an added question even when dedup is true)
  assert.deepEqual(filterQuestions(qs, { dedup: true, termScope: "fall_new" }).map((q) => q.id), ["S3", "S4"]);

  // Mock exam with termScope = "fall" excludes removed questions; "fall_new" draws only newly added
  const examFall = buildMockExam({ singles: qs, multis: [], essays: [] }, { singleCount: 10, multiCount: 0, essayCount: 0, dedup: false, termScope: "fall" });
  assert.deepEqual(examFall.singles.map((q) => q.id).sort(), ["S1", "S3", "S4"]);

  const examNew = buildMockExam({ singles: qs, multis: [], essays: [] }, { singleCount: 10, multiCount: 0, essayCount: 0, dedup: true, termScope: "fall_new" });
  assert.deepEqual(examNew.singles.map((q) => q.id).sort(), ["S3", "S4"]);
});

test("store defaults termScope to all and persists scope preference", () => {
  const storage = makeMemoryStorage();
  const s1 = createStore(storage);
  assert.equal(s1.getState().settings.termScope, "all");
  s1.updateSetting("termScope", "fall_new");
  const s2 = createStore(storage);
  assert.equal(s2.getState().settings.termScope, "fall_new");
});
