import { gradeObjectiveAnswer, filterQuestions, buildMockExam, scoreMockExam, decideAutoAdvance } from "./engine.js";

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderRevisionTag(item) {
  if (!item) return "";
  if (item.revision === "added") {
    return `<span class="rev-tag rev-tag-added" title="2026年秋季学期修订新增题">新增题</span>`;
  }
  if (item.revision === "removed") {
    return `<span class="rev-tag rev-tag-removed" title="2026年秋季学期修订已删减（保留供对照）">删减题</span>`;
  }
  return "";
}

function getTopicLabel(meta, topicId) {
  const t = (meta.topics || []).find((x) => x.id === Number(topicId));
  return t ? `${t.code} · ${t.short || t.title}` : `专题 ${topicId}`;
}

function getPrincipleTitle(meta, pid) {
  const p = (meta.principles || []).find((x) => x.id === Number(pid));
  return p ? `原理${p.id}：${p.title}` : `原理${pid}`;
}

export function createQuizController({ data, store, ui }) {
  const quizState = {
    mode: "single", // "single" | "multi"
    topicId: 0,
    principleId: 0,
    status: "all", // "all" | "unanswered" | "wrong" | "bookmarked" | "errata"
    index: 0,
    pendingMulti: new Set(),
    filtered: [],
    showHelp: false,
    autoAdvanceTimer: null,
    autoAdvancingId: null,
    sessionPinnedId: null,
  };

  // Mock exam state (default matches real exam: 9×2 + 8×4 + 2×25 = 100 pts, 50 min)
  const mockState = {
    phase: "setup", // "setup" | "running" | "result"
    exam: null,
    answers: {},
    essayScores: {},
    essayChecks: {},
    startedAt: 0,
    durationSec: 50 * 60,
    timerId: null,
    config: {
      preset: "real",
      singleCount: 9,
      multiCount: 8,
      essayCount: 2,
      durationMinutes: 50,
      weights: { single: 2, multi: 4, essay: 25 },
      dedup: true,
      preferHotspotEssays: true,
      wrongOnly: false,
      termScope: "all",
    },
  };

  function cancelAutoAdvance() {
    if (quizState.autoAdvanceTimer) {
      clearTimeout(quizState.autoAdvanceTimer);
      quizState.autoAdvanceTimer = null;
    }
    quizState.autoAdvancingId = null;
  }

  function refreshFiltered(preserveId = null) {
    const src = quizState.mode === "single" ? data.singles : data.multis;
    const st = store.getState();
    const list = filterQuestions(
      src,
      {
        dedup: st.settings.dedup,
        termScope: st.settings.termScope || "all",
        topicId: quizState.topicId || null,
        principleId: quizState.principleId || null,
        status: quizState.status,
      },
      st
    );
    // Keep the just-answered question pinned on screen (e.g., wrong answer under "未做" filter) until user steps away
    if (quizState.sessionPinnedId && !list.some((q) => q.id === quizState.sessionPinnedId)) {
      const pinned = src.find((q) => q.id === quizState.sessionPinnedId);
      if (pinned) {
        const insertAt = list.findIndex((q) => q.num > pinned.num);
        if (insertAt === -1) list.push(pinned);
        else list.splice(insertAt, 0, pinned);
      }
    }
    quizState.filtered = list;
    if (preserveId) {
      const idx = quizState.filtered.findIndex((q) => q.id === preserveId);
      if (idx >= 0) {
        quizState.index = idx;
        return;
      }
    }
    if (quizState.index >= quizState.filtered.length) {
      quizState.index = Math.max(0, quizState.filtered.length - 1);
    }
  }

  function openQuiz(mode, opts = {}) {
    cancelAutoAdvance();
    quizState.sessionPinnedId = null;
    quizState.mode = mode;
    quizState.topicId = opts.topicId ?? 0;
    quizState.principleId = opts.principleId ?? 0;
    quizState.status = opts.status ?? "all";
    quizState.pendingMulti.clear();
    if ("termScope" in opts && opts.termScope) {
      store.updateSetting("termScope", opts.termScope);
    }

    if (opts.questionId) {
      // Ensure jumping directly to a question is never hidden by termScope or dedup
      refreshFiltered(opts.questionId);
      if (!quizState.filtered.some((q) => q.id === opts.questionId)) {
        if (store.getState().settings.termScope !== "all") {
          store.updateSetting("termScope", "all");
          refreshFiltered(opts.questionId);
        }
      }
      if (!quizState.filtered.some((q) => q.id === opts.questionId)) {
        store.updateSetting("dedup", false);
        refreshFiltered(opts.questionId);
      }
    } else {
      refreshFiltered();
      const scope = store.getState().settings.termScope || "all";
      if (!opts.topicId && !opts.principleId && quizState.status === "all" && scope === "all") {
        const saved = store.getState().lastPos[mode] || 0;
        quizState.index = Math.min(saved, Math.max(0, quizState.filtered.length - 1));
      } else {
        quizState.index = 0;
      }
    }
  }

  function getCurrentQuestion() {
    return quizState.filtered[quizState.index] || null;
  }

  function renderQuizView(container) {
    refreshFiltered(getCurrentQuestion()?.id);
    const st = store.getState();
    const { dedup, reciteMode, autoAdvance, gradingMode } = st.settings;
    const termScope = st.settings.termScope || "all";
    const isSingle = quizState.mode === "single";
    const srcPool = isSingle ? data.singles : data.multis;
    const totalRaw = srcPool.length;
    const fallAddedCnt = srcPool.filter((x) => x.revision === "added").length;
    const fallInBankCnt = srcPool.filter((x) => x.inFall2026 !== false).length;
    const errataCount = srcPool.filter((q) => q.errata && (termScope === "all" || (termScope === "fall" ? q.inFall2026 !== false : q.revision === "added"))).length;
    const q = getCurrentQuestion();

    const topicOptions = (data.meta.topics || [])
      .map(
        (t) =>
          `<option value="${t.id}" ${Number(quizState.topicId) === t.id ? "selected" : ""}>${esc(t.code)} · ${esc(t.short || t.title)}</option>`
      )
      .join("");

    const modeTabs = `
      <div class="toolbar">
        <div class="pill-scroll">
          <button type="button" class="pill ${isSingle ? "active" : ""}" data-qmode="single">单选题 (${data.singles.length})</button>
          <button type="button" class="pill ${!isSingle ? "active" : ""}" data-qmode="multi">多选题 (${data.multis.length})</button>
          <button type="button" class="pill" data-goto="mock">模拟测验</button>
        </div>
        <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="toggle-chip ${dedup ? "on" : ""}" id="btnToggleDedup" title="仅合并题干与选项实质相同的纯重复题">
            <span class="toggle-dot"></span>去重精刷 ${dedup ? "开" : "关"}
          </button>
          <button type="button" class="toggle-chip ${autoAdvance ? "on" : ""}" id="btnToggleAuto" title="选对自动跳下一题，做错停留并显示解析">
            <span class="toggle-dot"></span>答对跳题 ${autoAdvance ? "开" : "关"}
          </button>
          <button type="button" class="toggle-chip ${reciteMode ? "on" : ""}" id="btnToggleRecite" title="背题模式直接亮出答案与解析">
            <span class="toggle-dot"></span>背题模式 ${reciteMode ? "开" : "关"}
          </button>
          <button type="button" class="toggle-chip ${quizState.showHelp ? "on" : ""}" id="btnToggleQuizHelp" title="查看各开关功能说明及清空记录入口">
            ? 功能说明
          </button>
        </div>
      </div>
      ${
        quizState.showHelp
          ? `<div class="help-callout">
              <div><strong>26秋题库范围与标签：</strong>可在下方下拉框自由切换「全部题库」「仅练26秋新增（单选18 / 多选16 / 材料4）」或「26秋修订版（不含删减）」。秋季新增题会在题干后方带绿色 <strong>新增题</strong> 标签；删减题保留不删并在题干后方标 <strong>删减题</strong>（本次26秋较春季共新增38题、删减0题）。</div>
              <div><strong>答对跳题：</strong>默认开启（单选、多选均生效）。选对时绿标轻提示并自动跳到下一题；<strong>做错时自动停在当前题并展开完整解析</strong>，同时收入错题本；遇到含勘误双标提醒的题目也会停留以便查看。</div>
              <div><strong>去重精刷：</strong>自动合并题库中题干与选项完全重复的原题（单选 379→371 题，多选 367→361 题），不隐藏含不同干扰项的变式题；想按原题号逐题对照时关闭即可。</div>
              <div><strong>背题模式：</strong>开启后直接高亮正确答案并展开全部教材解析，不用逐题点选，适合考前快速浏览背诵。</div>
              <div><strong>勘误题：</strong>原题库答案与 2023 版教材有分歧的题目会同时显示原答案（防机考踩坑）和教材核对建议。</div>
              <div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:8px;border-top:1px dashed var(--border-strong);">
                <span>想重新二刷${isSingle ? "单选题" : "多选题"}？（会清空当前题型作答与错题，保留收藏夹）</span>
                <button type="button" class="btn btn-danger-outline btn-sm" id="btnClearCurrentType">清空${isSingle ? "单选" : "多选"}记录重刷</button>
              </div>
            </div>`
          : ""
      }
      <div class="toolbar">
        <select class="select-ctrl select-scope" id="quizScopeSelect" aria-label="题库范围">
          <option value="all" ${termScope === "all" ? "selected" : ""}>全部题库 (${totalRaw})</option>
          <option value="fall_new" ${termScope === "fall_new" ? "selected" : ""}>仅练26秋新增 (${fallAddedCnt})</option>
          <option value="fall" ${termScope === "fall" ? "selected" : ""}>26秋修订版 (${fallInBankCnt}，不含删减)</option>
        </select>
        <select class="select-ctrl" id="quizTopicSelect" aria-label="按专题筛选">
          <option value="0">全部 15 个专题</option>
          ${topicOptions}
        </select>
        ${
          quizState.principleId
            ? `<button type="button" class="pill active" id="btnClearPrinciple">${esc(getPrincipleTitle(data.meta, quizState.principleId))} ✕</button>`
            : ""
        }
        <div class="pill-scroll">
          <button type="button" class="pill ${quizState.status === "all" ? "active" : ""}" data-qstatus="all">全部</button>
          <button type="button" class="pill ${quizState.status === "unanswered" ? "active" : ""}" data-qstatus="unanswered">未做</button>
          <button type="button" class="pill ${quizState.status === "wrong" ? "active" : ""}" data-qstatus="wrong">错题</button>
          <button type="button" class="pill ${quizState.status === "bookmarked" ? "active" : ""}" data-qstatus="bookmarked">收藏</button>
          ${
            errataCount > 0
              ? `<button type="button" class="pill pill-crimson ${quizState.status === "errata" ? "active" : ""}" data-qstatus="errata">勘误题 (${errataCount})</button>`
              : ""
          }
        </div>
      </div>
    `;

    if (!q) {
      container.innerHTML = `
        <div class="stage-inner">
          ${modeTabs}
          <div class="sheet empty-state">
            <h3>当前筛选条件下没有题目</h3>
            <p>可以切换筛选条件或关闭「去重精刷」查看全部 ${totalRaw} 题。</p>
            <button type="button" class="btn btn-primary" id="btnResetQuizFilters">恢复查看全部题目</button>
          </div>
        </div>
      `;
      bindQuizEvents(container);
      return;
    }

    const ansRec = st.answers[q.id] || null;
    const isAnswered = Boolean(ansRec);
    const showResult = reciteMode || isAnswered;
    const isBookmarked = Boolean(st.bookmarks[q.id]);
    const graded = isAnswered ? gradeObjectiveAnswer(q, ansRec.choice, gradingMode) : null;
    const displayTarget = gradingMode === "official" ? q.officialAnswer : q.recommendedAnswer || q.officialAnswer;

    const optionsHtml = ["A", "B", "C", "D"]
      .map((letter) => {
        const text = q.options[letter] || "";
        let cls = "option-btn";
        let tag = "";

        if (showResult) {
          const inTarget = displayTarget.includes(letter);
          const inOfficial = q.officialAnswer.includes(letter);
          const picked = isAnswered && ansRec.choice.includes(letter);

          if (reciteMode && !isAnswered) {
            if (inTarget) {
              cls += " opt-correct";
              tag = `<span class="option-tag option-tag-ok">正确</span>`;
            }
          } else if (isAnswered) {
            if (picked && (inTarget || (gradingMode === "dual" && inOfficial))) {
              cls += " opt-correct";
              tag = `<span class="option-tag option-tag-ok">正确</span>`;
            } else if (picked) {
              cls += " opt-wrong";
              tag = `<span class="option-tag option-tag-err">误选</span>`;
            } else if (inTarget) {
              cls += q.type === "multi" ? " opt-missed" : " opt-correct";
              tag = `<span class="option-tag ${q.type === "multi" ? "option-tag-miss" : "option-tag-ok"}">${q.type === "multi" ? "漏选" : "正解"}</span>`;
            }
          }
        } else if (!isSingle && quizState.pendingMulti.has(letter)) {
          cls += " selected";
        }

        const disabled = showResult && !reciteMode ? "disabled" : "";
        return `
          <button type="button" class="${cls}" data-opt="${letter}" ${disabled}>
            <span class="option-key">${letter}</span>
            <span class="option-text">${esc(text)}</span>
            ${tag}
          </button>
        `;
      })
      .join("");

    let statusBadgeHtml = "";
    if (isAnswered && graded) {
      if (graded.isCorrect) {
        const extra = graded.isTextbookOnlyMatch
          ? "教材核对正确（机考请留意原答案）"
          : graded.isOfficialOnlyMatch
          ? "符合原题库答案（详见下方勘误）"
          : "回答正确";
        statusBadgeHtml = `<span class="answer-status-pill badge-green">${extra}</span>`;
      } else {
        statusBadgeHtml = `<span class="answer-status-pill badge-crimson">你的选择：${esc(ansRec.choice)}（答错已收错题本）</span>`;
      }
    }

    const errataHtml = q.errata
      ? `
        <div class="errata-banner">
          <div class="errata-banner-head">
            <span>⚠️ 原题库勘误双标提醒</span>
            <span class="badge badge-slate">原题库答案：${esc(q.officialAnswer)}</span>
            <span class="badge badge-green">2023教材核对：${esc(q.recommendedAnswer)}</span>
          </div>
          <div>${esc(q.errata)}</div>
        </div>
      `
      : "";

    const isAutoAdvancingThis = quizState.autoAdvancingId === q.id;
    const explanationHtml =
      showResult && isAutoAdvancingThis
        ? `<div class="auto-advance-bar">✓ 回答正确，正在自动进入下一题…</div>`
        : showResult
        ? `
        <div class="explanation-box">
          ${errataHtml}
          <div class="answer-summary-row">
            <span>参考答案：<strong class="answer-letter">${esc(q.recommendedAnswer)}</strong>${
              q.errata ? `（原题库：${esc(q.officialAnswer)}）` : ""
            }</span>
            ${statusBadgeHtml}
            ${
              isAnswered
                ? `<button type="button" class="btn-ghost-sm" id="btnRedoOne" style="margin-left:auto;">重做本题</button>`
                : ""
            }
          </div>
          <div class="exp-block"><strong>教材依据：</strong>${esc(q.explanation?.basis || "")}</div>
          <div class="exp-block"><strong>选项排错：</strong>${esc(q.explanation?.options || "")}</div>
          ${q.explanation?.tip ? `<div class="exp-tip"><strong>记忆技巧：</strong>${esc(q.explanation.tip)}</div>` : ""}
          <div class="exp-links">
            <button type="button" class="link-chip" data-jump-topic="${q.topicId}">复习 ${esc(getTopicLabel(data.meta, q.topicId))}</button>
            ${(q.principleIds || [])
              .map(
                (pid) =>
                  `<button type="button" class="link-chip" data-jump-principle="${pid}">${esc(getPrincipleTitle(data.meta, pid))}</button>`
              )
              .join("")}
            ${
              st.wrongIds[q.id]
                ? `<button type="button" class="link-chip" id="btnRemoveWrong" style="color:var(--green);">已掌握，移出错题本</button>`
                : ""
            }
          </div>
        </div>
      `
        : "";

    const multiActionHtml =
      !isSingle && !showResult
        ? `
        <div class="multi-submit-row">
          <span class="multi-hint">多选至少选 2 项（原题库规则：多选或少选均不得分）</span>
          <button type="button" class="btn btn-primary" id="btnSubmitMulti" ${quizState.pendingMulti.size < 2 ? "disabled" : ""}>
            确认提交 (${quizState.pendingMulti.size} 项)
          </button>
        </div>
      `
        : "";

    const dupPill =
      q.duplicatePeers && q.duplicatePeers.length > 0
        ? `<span class="badge badge-slate" title="去重精刷模式已自动合并这些完全重复的原题">同题：${esc(q.duplicatePeers.join(", "))}</span>`
        : "";

    container.innerHTML = `
      <div class="stage-inner">
        ${modeTabs}
        <article class="quiz-card" id="quizCardSwipe">
          <div class="quiz-meta-bar">
            <span class="badge badge-cobalt">${isSingle ? "单选" : "多选"} #${q.num}</span>
            <span class="badge badge-slate">${esc(getTopicLabel(data.meta, q.topicId))}</span>
            ${q.errata ? `<span class="badge badge-crimson">含勘误</span>` : ""}
            ${dupPill}
            <div class="quiz-meta-right">
              <button type="button" class="bookmark-btn ${isBookmarked ? "saved" : ""}" id="btnBookmarkQ">
                ${isBookmarked ? "★ 已收藏" : "☆ 收藏"}
              </button>
            </div>
          </div>

          <h2 class="quiz-stem">${q.num}. ${esc(q.stem)}${renderRevisionTag(q)}</h2>
          ${q.printNote ? `<div class="quiz-print-note">原卷校对说明：${esc(q.printNote)}</div>` : ""}

          <div class="option-list">${optionsHtml}</div>
          ${multiActionHtml}
          ${explanationHtml}
        </article>

        <div class="quiz-nav-bar">
          <button type="button" class="btn btn-outline" id="btnPrevQ" ${quizState.index <= 0 ? "disabled" : ""}>上一题</button>
          <div class="quiz-nav-center">
            <button type="button" class="btn btn-soft btn-sm" id="btnOpenSheet">题卡 ${quizState.index + 1} / ${quizState.filtered.length}</button>
          </div>
          <button type="button" class="btn btn-primary" id="btnNextQ" ${
            quizState.index >= quizState.filtered.length - 1 ? "disabled" : ""
          }>下一题</button>
        </div>

        <div class="shortcut-bar">
          快捷键：<kbd>A</kbd>-<kbd>D</kbd> 或 <kbd>1</kbd>-<kbd>4</kbd> 选选项 · <kbd>Enter</kbd> 提交/下一题 · <kbd>←</kbd><kbd>→</kbd> 切题 · <kbd>S</kbd> 收藏 · <kbd>M</kbd> 背题 · <kbd>G</kbd> 题卡
        </div>
      </div>
    `;

    bindQuizEvents(container);
    attachSwipe(container.querySelector("#quizCardSwipe"));
  }

  function applyGradedOutcome(q, choice, g, container) {
    cancelAutoAdvance();
    const st = store.getState();
    const nextItem = quizState.filtered[quizState.index + 1] || null;
    const decision = decideAutoAdvance(q, g, st.settings, Boolean(nextItem));

    // Pin current question so filtered views (like "未做") never drop it prematurely
    quizState.sessionPinnedId = q.id;
    store.recordAnswer(q.id, choice, g.isCorrect);

    if (decision.shouldAdvance && nextItem) {
      quizState.autoAdvancingId = q.id;
      renderQuizView(container);
      const targetNextId = nextItem.id;
      quizState.autoAdvanceTimer = setTimeout(() => {
        quizState.autoAdvanceTimer = null;
        quizState.autoAdvancingId = null;
        quizState.sessionPinnedId = null;
        refreshFiltered(targetNextId);
        saveLastPos();
        renderQuizView(container);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }, 420);
    } else {
      renderQuizView(container);
      if (decision.reason === "last") {
        ui.toast("回答正确！已完成当前筛选的最后一题");
      }
    }
  }

  function handleSelectOption(letter, container) {
    const q = getCurrentQuestion();
    if (!q) return;
    const st = store.getState();
    if (st.settings.reciteMode || st.answers[q.id]) return;

    if (q.type === "single") {
      const g = gradeObjectiveAnswer(q, letter, st.settings.gradingMode);
      applyGradedOutcome(q, letter, g, container);
    } else {
      if (quizState.pendingMulti.has(letter)) quizState.pendingMulti.delete(letter);
      else quizState.pendingMulti.add(letter);
      renderQuizView(container);
    }
  }

  function submitMulti(container) {
    const q = getCurrentQuestion();
    if (!q || q.type !== "multi" || quizState.pendingMulti.size < 2) return;
    const choice = [...quizState.pendingMulti].sort().join("");
    const g = gradeObjectiveAnswer(q, choice, store.getState().settings.gradingMode);
    quizState.pendingMulti.clear();
    applyGradedOutcome(q, choice, g, container);
  }

  function saveLastPos() {
    const scope = store.getState().settings.termScope || "all";
    if (!quizState.topicId && !quizState.principleId && quizState.status === "all" && scope === "all") {
      store.setLastPos(quizState.mode, quizState.index);
    }
  }

  function stepQuestion(delta, container) {
    const nextIdx = quizState.index + delta;
    if (nextIdx < 0 || nextIdx >= quizState.filtered.length) return;
    const targetId = quizState.filtered[nextIdx]?.id;
    cancelAutoAdvance();
    quizState.sessionPinnedId = null;
    quizState.pendingMulti.clear();
    refreshFiltered(targetId);
    saveLastPos();
    renderQuizView(container);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function attachSwipe(el) {
    if (!el) return;
    let sx = 0;
    let sy = 0;
    el.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener("touchend", (e) => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        const stage = document.getElementById("mainStage");
        if (dx < 0) stepQuestion(1, stage);
        else stepQuestion(-1, stage);
      }
    }, { passive: true });
  }

  function bindQuizEvents(container) {
    container.querySelectorAll("[data-qmode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = btn.getAttribute("data-qmode");
        openQuiz(m, { topicId: quizState.topicId, principleId: quizState.principleId, status: quizState.status });
        ui.navigate(m, { skipReset: true });
      });
    });

    container.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => ui.navigate(btn.getAttribute("data-goto")));
    });

    container.querySelectorAll("[data-qstatus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cancelAutoAdvance();
        quizState.sessionPinnedId = null;
        quizState.status = btn.getAttribute("data-qstatus");
        quizState.index = 0;
        quizState.pendingMulti.clear();
        renderQuizView(container);
      });
    });

    const scopeSel = container.querySelector("#quizScopeSelect");
    if (scopeSel) {
      scopeSel.addEventListener("change", () => {
        cancelAutoAdvance();
        quizState.sessionPinnedId = null;
        store.updateSetting("termScope", scopeSel.value);
        quizState.index = 0;
        quizState.pendingMulti.clear();
        const labelMap = {
          all: "已切换为：全部题库",
          fall_new: "已切换为：仅练 2026 秋季新增题",
          fall: "已切换为：2026 秋季修订版在册题（不含删减）",
        };
        ui.toast(labelMap[scopeSel.value] || "已切换题库范围");
        renderQuizView(container);
      });
    }

    const topicSel = container.querySelector("#quizTopicSelect");
    if (topicSel) {
      topicSel.addEventListener("change", () => {
        cancelAutoAdvance();
        quizState.sessionPinnedId = null;
        quizState.topicId = Number(topicSel.value);
        quizState.index = 0;
        quizState.pendingMulti.clear();
        renderQuizView(container);
      });
    }

    container.querySelector("#btnClearPrinciple")?.addEventListener("click", () => {
      cancelAutoAdvance();
      quizState.sessionPinnedId = null;
      quizState.principleId = 0;
      quizState.index = 0;
      renderQuizView(container);
    });

    container.querySelector("#btnToggleDedup")?.addEventListener("click", () => {
      const cur = store.getState().settings.dedup;
      store.updateSetting("dedup", !cur);
      ui.toast(!cur ? "已开启去重精刷（合并纯重复题）" : "已切换为全量原题模式");
      renderQuizView(container);
    });

    container.querySelector("#btnToggleRecite")?.addEventListener("click", () => {
      const cur = store.getState().settings.reciteMode;
      store.updateSetting("reciteMode", !cur);
      renderQuizView(container);
    });

    container.querySelector("#btnToggleQuizHelp")?.addEventListener("click", () => {
      quizState.showHelp = !quizState.showHelp;
      renderQuizView(container);
    });

    container.querySelector("#btnClearCurrentType")?.addEventListener("click", () => {
      const label = quizState.mode === "single" ? "单选题" : "多选题";
      if (!window.confirm(`确定清空全部${label}的作答记录与错题，从第 1 题重新刷吗？（收藏夹和大题标记会保留）`)) return;
      store.clearAnswersByType(quizState.mode);
      quizState.index = 0;
      quizState.pendingMulti.clear();
      ui.toast(`已清空${label}记录，可以重新开刷`);
      renderQuizView(container);
    });

    container.querySelector("#btnToggleAuto")?.addEventListener("click", () => {
      const cur = store.getState().settings.autoAdvance;
      store.updateSetting("autoAdvance", !cur);
      ui.toast(!cur ? "已开启：答对自动跳下一题，答错停看解析" : "已关闭自动跳题（每题均停留看解析）");
      renderQuizView(container);
    });

    container.querySelector("#btnResetQuizFilters")?.addEventListener("click", () => {
      store.updateSetting("termScope", "all");
      quizState.topicId = 0;
      quizState.principleId = 0;
      quizState.status = "all";
      quizState.index = 0;
      renderQuizView(container);
    });

    container.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => handleSelectOption(btn.getAttribute("data-opt"), container));
    });

    container.querySelector("#btnSubmitMulti")?.addEventListener("click", () => submitMulti(container));

    container.querySelector("#btnRedoOne")?.addEventListener("click", () => {
      const q = getCurrentQuestion();
      if (!q) return;
      cancelAutoAdvance();
      store.clearAnswer(q.id);
      quizState.pendingMulti.clear();
      renderQuizView(container);
    });

    container.querySelector("#btnBookmarkQ")?.addEventListener("click", () => {
      const q = getCurrentQuestion();
      if (!q) return;
      const saved = store.toggleBookmark(q.id);
      ui.toast(saved ? "已加入收藏夹" : "已取消收藏");
      renderQuizView(container);
    });

    container.querySelector("#btnRemoveWrong")?.addEventListener("click", () => {
      const q = getCurrentQuestion();
      if (!q) return;
      store.removeWrong(q.id);
      ui.toast("已从错题本移出");
      renderQuizView(container);
    });

    container.querySelector("#btnPrevQ")?.addEventListener("click", () => stepQuestion(-1, container));
    container.querySelector("#btnNextQ")?.addEventListener("click", () => stepQuestion(1, container));
    container.querySelector("#btnOpenSheet")?.addEventListener("click", () => openSheetDrawer(container));

    container.querySelectorAll("[data-jump-topic]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openTopic(Number(btn.getAttribute("data-jump-topic"))));
    });
    container.querySelectorAll("[data-jump-principle]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openPrinciple(Number(btn.getAttribute("data-jump-principle"))));
    });
  }

  function openSheetDrawer(container) {
    const st = store.getState();
    const drawer = document.getElementById("sheetDrawer");
    const backdrop = document.getElementById("sheetBackdrop");
    const grid = document.getElementById("sheetGrid");
    document.getElementById("sheetTitle").textContent = `${quizState.mode === "single" ? "单选题" : "多选题"}答题卡`;
    const scopeNow = st.settings.termScope || "all";
    const scopeTag = scopeNow === "fall_new" ? "仅26秋新增 · " : scopeNow === "fall" ? "26秋修订版 · " : "";
    document.getElementById("sheetSub").textContent = `${scopeTag}当前筛选共 ${quizState.filtered.length} 题`;

    grid.innerHTML = quizState.filtered
      .map((q, idx) => {
        const rec = st.answers[q.id];
        let cls = "sheet-cell";
        if (idx === quizState.index) cls += " current";
        if (rec) cls += rec.isCorrect ? " correct" : " wrong";
        return `<button type="button" class="${cls}" data-sheet-idx="${idx}">${q.num}${q.errata ? '<i class="err-flag"></i>' : ""}</button>`;
      })
      .join("");

    grid.querySelectorAll("[data-sheet-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = quizState.filtered[Number(btn.getAttribute("data-sheet-idx"))]?.id;
        cancelAutoAdvance();
        quizState.sessionPinnedId = null;
        quizState.pendingMulti.clear();
        refreshFiltered(targetId);
        saveLastPos();
        ui.closeSheet();
        renderQuizView(container);
      });
    });

    backdrop.hidden = false;
    drawer.hidden = false;
  }

  function handleKeyDown(e, container) {
    const q = getCurrentQuestion();
    if (!q) return;
    const key = e.key.toLowerCase();
    const numMap = { "1": "A", "2": "B", "3": "C", "4": "D" };
    if (["a", "b", "c", "d"].includes(key)) {
      e.preventDefault();
      handleSelectOption(key.toUpperCase(), container);
    } else if (numMap[key]) {
      e.preventDefault();
      handleSelectOption(numMap[key], container);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepQuestion(-1, container);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepQuestion(1, container);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const st = store.getState();
      if (q.type === "multi" && !st.answers[q.id] && !st.settings.reciteMode && quizState.pendingMulti.size >= 2) {
        submitMulti(container);
      } else {
        stepQuestion(1, container);
      }
    } else if (key === "s") {
      e.preventDefault();
      const saved = store.toggleBookmark(q.id);
      ui.toast(saved ? "已加入收藏夹" : "已取消收藏");
      renderQuizView(container);
    } else if (key === "m") {
      e.preventDefault();
      store.updateSetting("reciteMode", !store.getState().settings.reciteMode);
      renderQuizView(container);
    } else if (key === "g") {
      e.preventDefault();
      openSheetDrawer(container);
    }
  }

  /* ===================== MOCK EXAM ===================== */
  function stopTimer() {
    if (mockState.timerId) {
      clearInterval(mockState.timerId);
      mockState.timerId = null;
    }
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function renderMockView(container) {
    const st = store.getState();

    if (mockState.phase === "setup") {
      const cfg = mockState.config;
      const historyHtml = st.mockHistory.length
        ? `<div class="sheet" style="margin-top:16px;">
            <h3 class="section-heading">最近模拟记录</h3>
            ${st.mockHistory
              .slice(0, 6)
              .map(
                (h) => `
                <div class="setting-row">
                  <div>
                    <div class="setting-title">${h.totalScore} / ${h.maxScore} 分</div>
                    <div class="setting-desc">客观题 ${h.objectiveScore} 分 · 材料题自评 ${h.essayScore} 分</div>
                  </div>
                  <span class="badge badge-slate">${new Date(h.ts).toLocaleDateString()}</span>
                </div>`
              )
              .join("")}
          </div>`
        : "";

      container.innerHTML = `
        <div class="stage-inner">
          <div class="page-head">
            <div>
              <h1 class="page-title">期末全真模拟测验</h1>
              <p class="page-desc">默认按真实期末试卷配比组卷（单选 2 分×9 + 多选 4 分×8 + 材料分析 25 分×2 = 100 分，限时 50 分钟）；交卷自动判客观题并展开材料题踩点自评。</p>
            </div>
          </div>

          <div class="sheet">
            <h3 class="section-heading">选择组卷方案</h3>
            <div class="toolbar" style="margin-bottom:18px;">
              <button type="button" class="btn ${cfg.preset === "real" ? "btn-primary" : "btn-outline"} btn-sm" data-preset="real">真实期末卷（9单选×2 + 8多选×4 + 2材料×25 = 100分 · 50分钟）</button>
              <button type="button" class="btn ${cfg.preset === "intense" ? "btn-primary" : "btn-outline"} btn-sm" data-preset="intense">高强加练卷（18单选×2 + 16多选×4 + 2材料×25 = 150分 · 75分钟）</button>
              <button type="button" class="btn ${cfg.preset === "obj" ? "btn-primary" : "btn-outline"} btn-sm" data-preset="obj">纯客观速测（20单选×2 + 15多选×4 = 100分 · 30分钟）</button>
            </div>

            <div class="setting-row">
              <div>
                <div class="setting-title">抽题范围（学期版本）</div>
                <div class="setting-desc">可选全部题库、2026 秋季在册题（不含删减）或仅抽 26 秋季新增题（单选 18 + 多选 16 + 材料 4）</div>
              </div>
              <select class="select-ctrl" id="mockTermScope" aria-label="模拟考抽题范围">
                <option value="all" ${(cfg.termScope || st.settings.termScope || "all") === "all" ? "selected" : ""}>全部题库（856 题）</option>
                <option value="fall" ${(cfg.termScope || st.settings.termScope || "all") === "fall" ? "selected" : ""}>26秋修订版（不含删减）</option>
                <option value="fall_new" ${(cfg.termScope || st.settings.termScope || "all") === "fall_new" ? "selected" : ""}>仅抽26秋新增题（38 题）</option>
              </select>
            </div>
            <div class="setting-row">
              <div>
                <div class="setting-title">使用去重精刷题库</div>
                <div class="setting-desc">避免同一套卷抽到完全重复的原题</div>
              </div>
              <input type="checkbox" id="mockDedup" ${cfg.dedup ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--accent);" />
            </div>
            <div class="setting-row">
              <div>
                <div class="setting-title">材料题优先抽取近期热点押题</div>
                <div class="setting-desc">优先覆盖新质生产力、AI 监管、二十届三中/四中全会、“十五五”规划建议等</div>
              </div>
              <input type="checkbox" id="mockHotspot" ${cfg.preferHotspotEssays ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--accent);" />
            </div>
            <div class="setting-row">
              <div>
                <div class="setting-title">仅从错题本抽取客观题</div>
                <div class="setting-desc">当前错题本共 ${Object.keys(st.wrongIds).length} 题（不足时自动补足）</div>
              </div>
              <input type="checkbox" id="mockWrongOnly" ${cfg.wrongOnly ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--accent);" />
            </div>

            <div style="margin-top:22px;">
              <button type="button" class="btn btn-primary" id="btnStartMock">开始计时模拟</button>
            </div>
          </div>
          ${historyHtml}
        </div>
      `;

      container.querySelectorAll("[data-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = btn.getAttribute("data-preset");
          if (p === "real") {
            Object.assign(mockState.config, { preset: "real", singleCount: 9, multiCount: 8, essayCount: 2, durationMinutes: 50, weights: { single: 2, multi: 4, essay: 25 } });
          } else if (p === "intense") {
            Object.assign(mockState.config, { preset: "intense", singleCount: 18, multiCount: 16, essayCount: 2, durationMinutes: 75, weights: { single: 2, multi: 4, essay: 25 } });
          } else {
            Object.assign(mockState.config, { preset: "obj", singleCount: 20, multiCount: 15, essayCount: 0, durationMinutes: 30, weights: { single: 2, multi: 4, essay: 25 } });
          }
          renderMockView(container);
        });
      });

      container.querySelector("#btnStartMock").addEventListener("click", () => {
        mockState.config.termScope = container.querySelector("#mockTermScope")?.value || "all";
        mockState.config.dedup = container.querySelector("#mockDedup").checked;
        mockState.config.preferHotspotEssays = container.querySelector("#mockHotspot").checked;
        mockState.config.wrongOnly = container.querySelector("#mockWrongOnly").checked;
        mockState.exam = buildMockExam(
          { singles: data.singles, multis: data.multis, essays: data.essays },
          { ...mockState.config, wrongIds: st.wrongIds }
        );
        mockState.answers = {};
        mockState.essayScores = {};
        mockState.essayChecks = {};
        mockState.startedAt = Date.now();
        mockState.durationSec = mockState.exam.durationSec;
        mockState.phase = "running";
        stopTimer();
        mockState.timerId = setInterval(() => {
          const el = document.getElementById("mockClock");
          if (!el) return;
          const elapsed = (Date.now() - mockState.startedAt) / 1000;
          el.textContent = formatDuration(mockState.durationSec - elapsed);
        }, 1000);
        renderMockView(container);
        window.scrollTo({ top: 0 });
      });
      return;
    }

    if (mockState.phase === "running") {
      const exam = mockState.exam;
      const answeredCount = Object.keys(mockState.answers).filter((k) => mockState.answers[k]).length;
      const objTotal = exam.singles.length + exam.multis.length;
      const elapsed = (Date.now() - mockState.startedAt) / 1000;

      const renderPaperQ = (q, idx, label) => {
        const picked = mockState.answers[q.id] || "";
        return `
          <div class="sheet" style="margin-bottom:14px;">
            <div class="quiz-meta-bar">
              <span class="badge badge-cobalt">${label} ${idx + 1}</span>
              <span class="badge badge-slate">原题 #${q.num}</span>
            </div>
            <p class="quiz-stem" style="font-size:16px;margin-bottom:14px;">${esc(q.stem)}${renderRevisionTag(q)}</p>
            <div class="option-list">
              ${["A", "B", "C", "D"]
                .map((c) => {
                  const sel = picked.includes(c) ? "selected" : "";
                  return `<button type="button" class="option-btn ${sel}" data-mock-q="${q.id}" data-mock-type="${q.type}" data-mock-opt="${c}">
                    <span class="option-key">${c}</span>
                    <span class="option-text">${esc(q.options[c])}</span>
                  </button>`;
                })
                .join("")}
            </div>
          </div>
        `;
      };

      const wSingle = exam.weights?.single ?? 2;
      const wMulti = exam.weights?.multi ?? 4;
      const wEssay = exam.weights?.essay ?? 25;

      const essaysPaper = exam.essays.length
        ? `<h2 style="margin:24px 0 12px;font-size:18px;">三、材料分析题（共 ${exam.essays.length} 题，每题 ${wEssay} 分，交卷后对照要点自评）</h2>` +
          exam.essays
            .map(
              (e, idx) => `
              <div class="sheet" style="margin-bottom:14px;">
                <div class="quiz-meta-bar">
                  <span class="badge badge-cobalt">材料题 ${idx + 1}</span>
                  <span class="badge badge-slate">原题 #${e.num} · ${esc(e.title)}${renderRevisionTag(e)}</span>
                  ${e.isRecentHotspot ? `<span class="badge badge-crimson">${esc(e.hotspotTag || "近期热点")}</span>` : ""}
                </div>
                ${e.materials
                  .map(
                    (m) => `<div class="essay-material-block"><div class="essay-material-label">${esc(m.label)}</div><div class="serif-prose"><p>${esc(m.text)}</p></div></div>`
                  )
                  .join("")}
                ${e.subQuestions
                  .map((sq) => `<p class="subq-question" style="margin:8px 0;">${esc(sq.label)} ${esc(sq.question)}</p>`)
                  .join("")}
              </div>`
            )
            .join("")
        : "";

      container.innerHTML = `
        <div class="stage-inner">
          <div class="mock-topbar">
            <div>
              <strong>模拟测验进行中</strong>
              <span class="badge badge-slate" style="margin-left:8px;">客观题已答 ${answeredCount} / ${objTotal}</span>
            </div>
            <div style="display:flex;align-items:center;gap:12px;">
              <span class="mock-timer" id="mockClock">${formatDuration(mockState.durationSec - elapsed)}</span>
              <button type="button" class="btn btn-outline btn-sm" id="btnCancelMock">放弃</button>
              <button type="button" class="btn btn-primary btn-sm" id="btnFinishMock">交卷判分</button>
            </div>
          </div>

          <h2 style="margin:12px 0;font-size:18px;">一、单项选择题（共 ${exam.singles.length} 题，每题 ${wSingle} 分，共 ${exam.singles.length * wSingle} 分）</h2>
          ${exam.singles.map((q, i) => renderPaperQ(q, i, "单选")).join("")}

          <h2 style="margin:24px 0 12px;font-size:18px;">二、多项选择题（共 ${exam.multis.length} 题，每题 ${wMulti} 分，共 ${exam.multis.length * wMulti} 分，多选少选不得分）</h2>
          ${exam.multis.map((q, i) => renderPaperQ(q, i, "多选")).join("")}

          ${essaysPaper}

          <div style="text-align:center;margin:28px 0;">
            <button type="button" class="btn btn-primary" id="btnFinishMockBottom">交卷并查看成绩单与解析</button>
          </div>
        </div>
      `;

      container.querySelectorAll("[data-mock-q]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qid = btn.getAttribute("data-mock-q");
          const tp = btn.getAttribute("data-mock-type");
          const opt = btn.getAttribute("data-mock-opt");
          if (tp === "single") {
            mockState.answers[qid] = opt;
          } else {
            const set = new Set((mockState.answers[qid] || "").split("").filter(Boolean));
            if (set.has(opt)) set.delete(opt);
            else set.add(opt);
            mockState.answers[qid] = [...set].sort().join("");
          }
          // Update visual selection without losing scroll position
          const parent = btn.closest(".option-list");
          const cur = mockState.answers[qid] || "";
          parent.querySelectorAll("[data-mock-opt]").forEach((b) => {
            b.classList.toggle("selected", cur.includes(b.getAttribute("data-mock-opt")));
          });
          const cnt = Object.keys(mockState.answers).filter((k) => mockState.answers[k]).length;
          const badge = container.querySelector(".mock-topbar .badge");
          if (badge) badge.textContent = `客观题已答 ${cnt} / ${objTotal}`;
        });
      });

      const doSubmit = () => {
        stopTimer();
        const res = scoreMockExam(exam, mockState.answers, mockState.essayScores, st.settings.gradingMode);
        // Record wrong objective items into mistake book
        for (const q of [...exam.singles, ...exam.multis]) {
          const choice = mockState.answers[q.id] || "";
          if (choice) {
            store.recordAnswer(q.id, choice, res.details[q.id].isCorrect);
          } else {
            store.recordAnswer(q.id, "", false);
          }
        }
        store.addMockRecord({
          totalScore: res.totalScore,
          objectiveScore: res.objectiveScore,
          essayScore: res.essayScore,
          maxScore: res.maxScore,
        });
        mockState.phase = "result";
        renderMockView(container);
        window.scrollTo({ top: 0 });
      };

      container.querySelector("#btnFinishMock").addEventListener("click", doSubmit);
      container.querySelector("#btnFinishMockBottom").addEventListener("click", doSubmit);
      container.querySelector("#btnCancelMock").addEventListener("click", () => {
        stopTimer();
        mockState.phase = "setup";
        renderMockView(container);
      });
      return;
    }

    // Result & Essay Self-Grading phase
    const exam = mockState.exam;
    const res = scoreMockExam(exam, mockState.answers, mockState.essayScores, st.settings.gradingMode);
    const wrongItems = [...exam.singles, ...exam.multis].filter((q) => !res.details[q.id].isCorrect);

    const wEssay = exam.weights?.essay ?? 25;
    const essayGradeHtml = exam.essays.length
      ? `<div class="sheet">
          <h3 class="section-heading">材料分析题踩点自评（勾选你想到的得分要点，自动折算每题 ${wEssay} 分）</h3>
          ${exam.essays
            .map((e, idx) => {
              const allPts = e.subQuestions.flatMap((sq, sIdx) =>
                sq.keyPoints.map((kp, kIdx) => ({ key: `${e.id}_${sIdx}_${kIdx}`, label: `${sq.label} ${kp}` }))
              );
              const curScore = mockState.essayScores[e.id] ?? 0;
              return `
                <div class="subq-card">
                  <div class="quiz-meta-bar">
                    <span class="badge badge-cobalt">材料题 ${idx + 1} · 原题 #${e.num}</span>
                    <strong>${esc(e.title)}</strong>
                    <span class="badge badge-green" style="margin-left:auto;">自评 ${curScore} / ${wEssay} 分</span>
                  </div>
                  ${allPts
                    .map(
                      (pt) => `
                      <label class="self-grade-item">
                        <input type="checkbox" data-essay-chk="${e.id}" data-pt-key="${pt.key}" ${
                        mockState.essayChecks[pt.key] ? "checked" : ""
                      } />
                        <span style="font-size:14px;">${esc(pt.label)}</span>
                      </label>`
                    )
                    .join("")}
                  <div style="display:flex;align-items:center;gap:12px;margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);">
                    <label style="font-size:13px;color:var(--ink-secondary);">微调得分：</label>
                    <input type="range" min="0" max="${wEssay}" step="1" value="${curScore}" data-essay-slider="${e.id}" style="flex:1;accent-color:var(--accent);" />
                    <button type="button" class="btn btn-outline btn-sm" data-mark-essay-review="${e.id}">标为需强化</button>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>`
      : "";

    const wrongReviewHtml = wrongItems.length
      ? `<div class="sheet">
          <h3 class="section-heading">本次客观题错题解析（已自动收进错题本，共 ${wrongItems.length} 题）</h3>
          ${wrongItems
            .map((q) => {
              const picked = mockState.answers[q.id] || "未作答";
              return `
                <div class="kb-item-block">
                  <div class="quiz-meta-bar" style="margin-bottom:8px;">
                    <span class="badge badge-crimson">${q.type === "single" ? "单选" : "多选"} #${q.num}</span>
                    <span class="badge badge-slate">你的选择：${esc(picked)}</span>
                    <span class="badge badge-green">答案：${esc(q.recommendedAnswer)}</span>
                  </div>
                  <p style="font-weight:600;margin:0 0 8px;">${esc(q.stem)}${renderRevisionTag(q)}</p>
                  <p style="font-size:14px;color:var(--ink-secondary);margin:0 0 4px;"><strong>依据：</strong>${esc(q.explanation?.basis)}</p>
                  <p style="font-size:14px;color:var(--ink-secondary);margin:0;"><strong>排错：</strong>${esc(q.explanation?.options)}</p>
                </div>
              `;
            })
            .join("")}
        </div>`
      : `<div class="sheet empty-state"><h3>本次客观题全部答对！</h3><p>稳扎稳打，继续巩固材料分析题与核心原理。</p></div>`;

    container.innerHTML = `
      <div class="stage-inner">
        <div class="sheet">
          <div class="mock-score-hero">
            <div class="mock-score-num">${res.totalScore} <span style="font-size:20px;color:var(--ink-muted);">/ ${res.maxScore}</span></div>
            <div class="mock-score-sub">
              单选 ${res.singleCorrect}/${res.singleTotal}（${res.singleScore}分）·
              多选 ${res.multiCorrect}/${res.multiTotal}（${res.multiScore}分）·
              材料题自评 ${res.essayScore}/${res.maxEssay}分
            </div>
            <div style="margin-top:18px;display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary" id="btnNewMock">再测一套新卷</button>
              <button type="button" class="btn btn-outline" id="btnGoWrongBook">去错题本复盘</button>
            </div>
          </div>
        </div>
        ${essayGradeHtml}
        ${wrongReviewHtml}
      </div>
    `;

    container.querySelectorAll("[data-essay-chk]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const eid = cb.getAttribute("data-essay-chk");
        const pk = cb.getAttribute("data-pt-key");
        mockState.essayChecks[pk] = cb.checked;
        const boxes = [...container.querySelectorAll(`[data-essay-chk="${eid}"]`)];
        const checked = boxes.filter((x) => x.checked).length;
        mockState.essayScores[eid] = Math.round((checked / Math.max(1, boxes.length)) * wEssay);
        // Update latest history record
        const updated = scoreMockExam(exam, mockState.answers, mockState.essayScores, st.settings.gradingMode);
        if (st.mockHistory[0]) {
          st.mockHistory[0].essayScore = updated.essayScore;
          st.mockHistory[0].totalScore = updated.totalScore;
        }
        renderMockView(container);
      });
    });

    container.querySelectorAll("[data-essay-slider]").forEach((sl) => {
      sl.addEventListener("input", () => {
        const eid = sl.getAttribute("data-essay-slider");
        mockState.essayScores[eid] = Number(sl.value);
        renderMockView(container);
      });
    });

    container.querySelectorAll("[data-mark-essay-review]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.setEssayStatus(btn.getAttribute("data-mark-essay-review"), "review");
        ui.toast("已将此材料题标为需强化");
      });
    });

    container.querySelector("#btnNewMock").addEventListener("click", () => {
      mockState.phase = "setup";
      renderMockView(container);
    });
    container.querySelector("#btnGoWrongBook").addEventListener("click", () => ui.navigate("mistakes"));
  }

  return {
    openQuiz,
    renderQuizView,
    renderMockView,
    handleKeyDown,
    stopTimer,
    cancelAutoAdvance,
  };
}
