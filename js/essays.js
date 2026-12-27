import { esc, renderRevisionTag } from "./quiz.js";
import { matchesTermScope } from "./engine.js";

export function createEssaysController({ data, store, ui }) {
  const state = {
    filterMode: "all", // "all" | "hotspot" | "review" | "mastered" | "bookmarked"
    principleId: 0,
    topicId: 0,
    activeId: null, // null = list view, "E100" = detail view
    revealState: {}, // { [subKey]: "none" | "hint" | "full" }
  };

  function getFiltered() {
    const st = store.getState();
    const termScope = st.settings.termScope || "all";
    return data.essays.filter((e) => {
      if (!matchesTermScope(e, termScope)) return false;
      if (state.filterMode === "hotspot" && !e.isRecentHotspot) return false;
      if (state.filterMode === "review" && st.essayStatus[e.id] !== "review") return false;
      if (state.filterMode === "mastered" && st.essayStatus[e.id] !== "mastered") return false;
      if (state.filterMode === "bookmarked" && !st.bookmarks[e.id]) return false;
      if (state.principleId && !(e.principleIds || []).includes(Number(state.principleId))) return false;
      if (state.topicId && !(e.topicIds || []).includes(Number(state.topicId))) return false;
      return true;
    });
  }

  function openEssay(opts = {}) {
    if ("termScope" in opts && opts.termScope) {
      store.updateSetting("termScope", opts.termScope);
    }
    if ("filterMode" in opts) state.filterMode = opts.filterMode;
    if ("principleId" in opts) state.principleId = opts.principleId || 0;
    if ("topicId" in opts) state.topicId = opts.topicId || 0;
    state.activeId = opts.essayId || null;
  }

  function render(container) {
    const list = getFiltered();
    const st = store.getState();
    const termScope = st.settings.termScope || "all";
    const scopedEssays = data.essays.filter((e) => matchesTermScope(e, termScope));
    const fallAddedCnt = data.essays.filter((e) => e.revision === "added").length;
    const fallInBankCnt = data.essays.filter((e) => e.inFall2026 !== false).length;
    const hotspotCount = scopedEssays.filter((e) => e.isRecentHotspot).length;
    const masteredCount = Object.values(st.essayStatus).filter((v) => v === "mastered").length;

    if (state.activeId) {
      renderDetail(container, list);
      return;
    }

    const pOptions = (data.meta.principles || [])
      .map((p) => `<option value="${p.id}" ${Number(state.principleId) === p.id ? "selected" : ""}>原理${p.id} · ${esc(p.title)}</option>`)
      .join("");
    const tOptions = (data.meta.topics || [])
      .map((t) => `<option value="${t.id}" ${Number(state.topicId) === t.id ? "selected" : ""}>${esc(t.code)} · ${esc(t.short || t.title)}</option>`)
      .join("");

    container.innerHTML = `
      <div class="stage-inner-wide">
        <div class="page-head">
          <div>
            <h1 class="page-title">材料分析题全量精解（${data.essays.length} 题）</h1>
            <p class="page-desc">补齐原题库全部缺失参考答案（含 26 秋新增 ${fallAddedCnt} 题） · 默认遮挡先思后看 · 已熟背 ${masteredCount} / ${data.essays.length} 题</p>
          </div>
        </div>

        <div class="toolbar">
          <div class="pill-scroll">
            <button type="button" class="pill ${state.filterMode === "all" ? "active" : ""}" data-efilter="all">全部 (${scopedEssays.length})</button>
            <button type="button" class="pill pill-crimson ${state.filterMode === "hotspot" ? "active" : ""}" data-efilter="hotspot">近期热点押题 (${hotspotCount})</button>
            <button type="button" class="pill ${state.filterMode === "review" ? "active" : ""}" data-efilter="review">待强化</button>
            <button type="button" class="pill ${state.filterMode === "mastered" ? "active" : ""}" data-efilter="mastered">已熟背 (${masteredCount})</button>
            <button type="button" class="pill ${state.filterMode === "bookmarked" ? "active" : ""}" data-efilter="bookmarked">收藏</button>
          </div>
        </div>

        <div class="toolbar">
          <select class="select-ctrl select-scope" id="essayScopeSel" aria-label="材料题题库范围">
            <option value="all" ${termScope === "all" ? "selected" : ""}>全部题库 (${data.essays.length})</option>
            <option value="fall_new" ${termScope === "fall_new" ? "selected" : ""}>仅练26秋新增 (${fallAddedCnt})</option>
            <option value="fall" ${termScope === "fall" ? "selected" : ""}>26秋修订版 (${fallInBankCnt}，不含删减)</option>
          </select>
          <select class="select-ctrl" id="essayPrincipleSel" aria-label="按17条核心原理筛选">
            <option value="0">按 17 条核心原理筛选（全部）</option>
            ${pOptions}
          </select>
          <select class="select-ctrl" id="essayTopicSel" aria-label="按专题筛选">
            <option value="0">按 15 个专题筛选（全部）</option>
            ${tOptions}
          </select>
          <span style="margin-left:auto;font-size:13px;color:var(--ink-muted);">共匹配 ${list.length} 题</span>
        </div>

        ${
          list.length === 0
            ? `<div class="sheet empty-state"><h3>暂无匹配的材料分析题</h3><p>试试放宽筛选条件查看全部 ${data.essays.length} 道大题。</p><button type="button" class="btn btn-primary" id="btnResetEssayFilters">重置筛选</button></div>`
            : `<div class="essay-list">
                ${list
                  .map((e) => {
                    const status = st.essayStatus[e.id];
                    const statusBadge =
                      status === "mastered"
                        ? `<span class="badge badge-green">已熟背</span>`
                        : status === "review"
                        ? `<span class="badge badge-amber">待强化</span>`
                        : "";
                    const firstQ = e.subQuestions[0]?.question || "";
                    return `
                      <button type="button" class="essay-list-card" data-open-essay="${e.id}">
                        <div style="min-width:0;flex:1;">
                          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                            <span class="badge badge-cobalt">材料 #${e.num}</span>
                            ${e.isRecentHotspot ? `<span class="badge badge-crimson">${esc(e.hotspotTag || "热点押题")}</span>` : ""}
                            ${statusBadge}
                            ${st.bookmarks[e.id] ? `<span class="badge badge-amber">★</span>` : ""}
                          </div>
                          <div class="essay-list-title">${esc(e.title)}${renderRevisionTag(e)}</div>
                          <div class="essay-list-preview">${esc(firstQ)}</div>
                        </div>
                        <span class="badge badge-slate" style="flex-shrink:0;">${e.subQuestions.length} 问</span>
                      </button>
                    `;
                  })
                  .join("")}
              </div>`
        }
      </div>
    `;

    container.querySelectorAll("[data-efilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filterMode = btn.getAttribute("data-efilter");
        render(container);
      });
    });
    container.querySelector("#essayScopeSel")?.addEventListener("change", (ev) => {
      store.updateSetting("termScope", ev.target.value);
      render(container);
    });
    container.querySelector("#essayPrincipleSel")?.addEventListener("change", (ev) => {
      state.principleId = Number(ev.target.value);
      render(container);
    });
    container.querySelector("#essayTopicSel")?.addEventListener("change", (ev) => {
      state.topicId = Number(ev.target.value);
      render(container);
    });
    container.querySelector("#btnResetEssayFilters")?.addEventListener("click", () => {
      store.updateSetting("termScope", "all");
      state.filterMode = "all";
      state.principleId = 0;
      state.topicId = 0;
      render(container);
    });
    container.querySelectorAll("[data-open-essay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeId = btn.getAttribute("data-open-essay");
        render(container);
        window.scrollTo({ top: 0 });
      });
    });
  }

  function renderDetail(container, list) {
    const essay = data.essays.find((x) => x.id === state.activeId);
    if (!essay) {
      state.activeId = null;
      render(container);
      return;
    }
    const navList = list.some((x) => x.id === essay.id) ? list : data.essays;
    const idx = navList.findIndex((x) => x.id === essay.id);
    const st = store.getState();
    const status = st.essayStatus[essay.id] || "";
    const isSaved = Boolean(st.bookmarks[essay.id]);

    const allFull = essay.subQuestions.every((_, i) => state.revealState[`${essay.id}_${i}`] === "full");

    const principlesChips = (essay.principleIds || [])
      .map((pid) => {
        const p = (data.meta.principles || []).find((x) => x.id === pid);
        return p ? `<button type="button" class="link-chip" data-jump-principle="${pid}">原理${pid}：${esc(p.title)}</button>` : "";
      })
      .join("");

    container.innerHTML = `
      <div class="stage-inner">
        <div class="toolbar">
          <button type="button" class="btn btn-outline btn-sm" id="btnBackEssays">返回大题列表</button>
          <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-soft btn-sm" id="btnToggleAllSub">${allFull ? "全部遮挡自测" : "展开全部答案"}</button>
            <button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" id="btnSaveEssay">${isSaved ? "★ 已收藏" : "☆ 收藏"}</button>
          </div>
        </div>

        <article class="sheet">
          <div class="quiz-meta-bar">
            <span class="badge badge-cobalt">材料分析 #${essay.num}</span>
            ${essay.isRecentHotspot ? `<span class="badge badge-crimson">${esc(essay.hotspotTag || "近期热点押题")}</span>` : ""}
            ${status === "mastered" ? `<span class="badge badge-green">已熟背</span>` : ""}
            ${status === "review" ? `<span class="badge badge-amber">待强化</span>` : ""}
          </div>

          <h1 style="margin:0 0 16px;font-size:21px;line-height:1.4;">${esc(essay.title)}${renderRevisionTag(essay)}</h1>

          ${essay.materials
            .map(
              (m) => `
              <div class="essay-material-block">
                <div class="essay-material-label">${esc(m.label)}</div>
                <div class="serif-prose">
                  ${String(m.text)
                    .split(/\n+/)
                    .filter(Boolean)
                    .map((p) => `<p>${esc(p)}</p>`)
                    .join("")}
                </div>
              </div>`
            )
            .join("")}

          ${essay.subQuestions
            .map((sq, sIdx) => {
              const sk = `${essay.id}_${sIdx}`;
              const rev = state.revealState[sk] || "none";
              return `
                <section class="subq-card">
                  <p class="subq-question">
                    ${esc(sq.label)} ${esc(sq.question)}
                    ${sq.scoreHint ? `<span class="badge badge-slate" style="margin-left:6px;">${esc(sq.scoreHint)}</span>` : ""}
                  </p>
                  <div class="subq-controls">
                    <button type="button" class="btn ${rev === "hint" ? "btn-primary" : "btn-outline"} btn-sm" data-rev="${sk}" data-target="hint">
                      ${rev === "hint" ? "隐藏原理提示" : "先看考察原理提示"}
                    </button>
                    <button type="button" class="btn ${rev === "full" ? "btn-primary" : "btn-soft"} btn-sm" data-rev="${sk}" data-target="full">
                      ${rev === "full" ? "收起参考答案" : "展开得分要点与解析"}
                    </button>
                  </div>
                  ${rev === "hint" || rev === "full" ? `<div class="subq-hint-box">${esc(sq.principleHint)}</div>` : ""}
                  ${
                    rev === "full"
                      ? `
                      <div class="subq-answer-box">
                        <div class="kb-section-label" style="margin-top:0;">核心得分要点（考场踩点速背）</div>
                        <ol class="keypoints-list">
                          ${sq.keyPoints.map((kp) => `<li>${esc(kp)}</li>`).join("")}
                        </ol>
                        <div class="kb-section-label">结合材料规范作答</div>
                        <div class="analysis-para">${esc(sq.analysis)}</div>
                      </div>`
                      : ""
                  }
                </section>
              `;
            })
            .join("")}

          <div class="kb-jump-row">
            ${principlesChips}
            <div style="margin-left:auto;display:flex;gap:8px;">
              <button type="button" class="btn ${status === "review" ? "btn-primary" : "btn-outline"} btn-sm" id="btnMarkReview">
                ${status === "review" ? "取消待强化" : "标记待强化"}
              </button>
              <button type="button" class="btn ${status === "mastered" ? "btn-primary" : "btn-outline"} btn-sm" id="btnMarkMastered">
                ${status === "mastered" ? "取消已熟背" : "标记已熟背"}
              </button>
            </div>
          </div>
        </article>

        <div class="quiz-nav-bar">
          <button type="button" class="btn btn-outline" id="btnPrevEssay" ${idx <= 0 ? "disabled" : ""}>上一道大题</button>
          <span style="font-size:13px;color:var(--ink-muted);">${idx + 1} / ${navList.length}</span>
          <button type="button" class="btn btn-primary" id="btnNextEssay" ${idx >= navList.length - 1 ? "disabled" : ""}>下一道大题</button>
        </div>
      </div>
    `;

    container.querySelector("#btnBackEssays").addEventListener("click", () => {
      state.activeId = null;
      render(container);
    });
    container.querySelector("#btnToggleAllSub").addEventListener("click", () => {
      const nextMode = allFull ? "none" : "full";
      essay.subQuestions.forEach((_, i) => {
        state.revealState[`${essay.id}_${i}`] = nextMode;
      });
      render(container);
    });
    container.querySelector("#btnSaveEssay").addEventListener("click", () => {
      const saved = store.toggleBookmark(essay.id);
      ui.toast(saved ? "已收藏此材料题" : "已取消收藏");
      render(container);
    });
    container.querySelectorAll("[data-rev]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sk = btn.getAttribute("data-rev");
        const target = btn.getAttribute("data-target");
        state.revealState[sk] = state.revealState[sk] === target ? "none" : target;
        render(container);
      });
    });
    container.querySelector("#btnMarkReview").addEventListener("click", () => {
      store.setEssayStatus(essay.id, status === "review" ? "" : "review");
      render(container);
    });
    container.querySelector("#btnMarkMastered").addEventListener("click", () => {
      store.setEssayStatus(essay.id, status === "mastered" ? "" : "mastered");
      render(container);
    });
    container.querySelectorAll("[data-jump-principle]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openPrinciple(Number(btn.getAttribute("data-jump-principle"))));
    });
    container.querySelector("#btnPrevEssay")?.addEventListener("click", () => {
      if (idx > 0) {
        state.activeId = navList[idx - 1].id;
        render(container);
        window.scrollTo({ top: 0 });
      }
    });
    container.querySelector("#btnNextEssay")?.addEventListener("click", () => {
      if (idx < navList.length - 1) {
        state.activeId = navList[idx + 1].id;
        render(container);
        window.scrollTo({ top: 0 });
      }
    });
  }

  return { openEssay, render };
}
