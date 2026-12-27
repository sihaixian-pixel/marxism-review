/**
 * Local persistence layer for study progress, mistake book, bookmarks, and preferences.
 * Safe against corrupted JSON or restricted storage environments (e.g., private mode).
 */

export const STORAGE_KEY = "marxism_review_state_v1";

export function defaultState() {
  return {
    version: 2,
    answers: {},      // { [qid]: { choice: "A"|"AB", isCorrect: boolean, ts: number } }
    wrongIds: {},     // { [qid]: true }
    bookmarks: {},    // { [qid]: true } (supports S/M/E IDs)
    essayStatus: {},  // { [eid]: "mastered" | "review" }
    mockHistory: [],  // [{ ts, totalScore, objectiveScore, essayScore, maxScore }]
    settings: {
      theme: "light",           // "light" | "dark"
      dedup: true,              // conservative dedup mode
      reciteMode: false,        // show answers & explanations immediately
      autoAdvance: true,        // auto jump to next question after correct single/multi answer
      gradingMode: "dual",      // "dual" | "official" | "textbook"
      termScope: "all",         // "all" | "fall" | "fall_new"
      clozeHidden: true,        // cloze recitation hidden by default when enabled
      disclaimerAck: false,     // auto-show disclaimer modal once on first visit
    },
    lastPos: {
      single: 0,
      multi: 0,
      essays: 0,
    },
  };
}

function mergeState(parsed) {
  const base = defaultState();
  if (!parsed || typeof parsed !== "object") return base;
  const incomingSettings = parsed.settings && typeof parsed.settings === "object" ? { ...parsed.settings } : {};
  const incomingVersion = Number(parsed.version || 1);
  // Migrate v1 -> v2: enable new default auto-advance on correct answers (single & multi)
  if (incomingVersion < 2) {
    incomingSettings.autoAdvance = true;
  }
  return {
    version: 2,
    answers: parsed.answers && typeof parsed.answers === "object" ? { ...parsed.answers } : {},
    wrongIds: parsed.wrongIds && typeof parsed.wrongIds === "object" ? { ...parsed.wrongIds } : {},
    bookmarks: parsed.bookmarks && typeof parsed.bookmarks === "object" ? { ...parsed.bookmarks } : {},
    essayStatus: parsed.essayStatus && typeof parsed.essayStatus === "object" ? { ...parsed.essayStatus } : {},
    mockHistory: Array.isArray(parsed.mockHistory) ? parsed.mockHistory.slice(0, 30) : [],
    settings: {
      ...base.settings,
      ...incomingSettings,
    },
    lastPos: {
      ...base.lastPos,
      ...(parsed.lastPos && typeof parsed.lastPos === "object" ? parsed.lastPos : {}),
    },
  };
}

export function createStore(storageImpl = null) {
  const storage =
    storageImpl ||
    (typeof window !== "undefined" && window.localStorage
      ? window.localStorage
      : {
          _m: {},
          getItem(k) { return Object.prototype.hasOwnProperty.call(this._m, k) ? this._m[k] : null; },
          setItem(k, v) { this._m[k] = String(v); },
          removeItem(k) { delete this._m[k]; },
        });

  let state = defaultState();
  const listeners = new Set();

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw) {
      state = mergeState(JSON.parse(raw));
    }
  } catch {
    state = defaultState();
  }

  function persist() {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota or private-mode errors
    }
    listeners.forEach((fn) => {
      try { fn(state); } catch { /* noop */ }
    });
  }

  return {
    getState() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    recordAnswer(qid, choice, isCorrect) {
      state.answers[qid] = { choice, isCorrect: Boolean(isCorrect), ts: Date.now() };
      if (!isCorrect) {
        state.wrongIds[qid] = true;
      }
      persist();
    },
    removeWrong(qid) {
      delete state.wrongIds[qid];
      persist();
    },
    clearAnswer(qid) {
      delete state.answers[qid];
      persist();
    },
    clearAnswersByType(type = "all") {
      const prefix = type === "single" ? "S" : type === "multi" ? "M" : "";
      Object.keys(state.answers).forEach((qid) => {
        if (!prefix || qid.startsWith(prefix)) delete state.answers[qid];
      });
      Object.keys(state.wrongIds).forEach((qid) => {
        if (!prefix || qid.startsWith(prefix)) delete state.wrongIds[qid];
      });
      if (type === "single" || type === "all") state.lastPos.single = 0;
      if (type === "multi" || type === "all") state.lastPos.multi = 0;
      persist();
    },
    toggleBookmark(id) {
      if (state.bookmarks[id]) {
        delete state.bookmarks[id];
      } else {
        state.bookmarks[id] = true;
      }
      persist();
      return Boolean(state.bookmarks[id]);
    },
    setEssayStatus(eid, status) {
      if (!status) {
        delete state.essayStatus[eid];
      } else {
        state.essayStatus[eid] = status;
      }
      persist();
    },
    updateSetting(key, value) {
      state.settings[key] = value;
      persist();
    },
    setLastPos(section, index) {
      state.lastPos[section] = index;
      persist();
    },
    addMockRecord(rec) {
      state.mockHistory.unshift({ ...rec, ts: Date.now() });
      if (state.mockHistory.length > 30) state.mockHistory.length = 30;
      persist();
    },
    resetProgress() {
      const keepSettings = { ...state.settings };
      state = defaultState();
      state.settings = keepSettings;
      persist();
    },
    exportJSON() {
      return JSON.stringify({ exportedAt: new Date().toISOString(), app: "marxism-review", data: state }, null, 2);
    },
    importJSON(rawText) {
      try {
        const obj = JSON.parse(rawText);
        const payload = obj && obj.data && typeof obj.data === "object" ? obj.data : obj;
        if (!payload || typeof payload !== "object") return false;
        if (!("answers" in payload) && !("bookmarks" in payload) && !("essayStatus" in payload)) {
          return false;
        }
        state = mergeState(payload);
        persist();
        return true;
      } catch {
        return false;
      }
    },
  };
}
