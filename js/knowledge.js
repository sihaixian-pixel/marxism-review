import { renderClozeSegments } from "./engine.js";
import { esc } from "./quiz.js";

function renderClozeHtml(text, clozeOn) {
  return renderClozeSegments(text)
    .map((seg) => {
      if (seg.type === "text") return esc(seg.value);
      return `<span class="cloze ${clozeOn ? "masked" : ""}" role="button" tabindex="0" title="点击显示或隐藏关键词">${esc(seg.value)}</span>`;
    })
    .join("");
}

export function createKnowledgeController({ data, store, ui }) {
  const state = {
    clozeOn: false,
    activeTopicId: 0, // 0 = all topics
    highlightPrincipleId: null,
  };

  function bindClozeClicks(container) {
    container.querySelectorAll(".cloze").forEach((el) => {
      const toggle = () => el.classList.toggle("masked");
      el.addEventListener("click", toggle);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      });
    });
  }

  function renderPrinciples(container, focusId = null) {
    if (focusId) state.highlightPrincipleId = focusId;

    const singleByP = {};
    const multiByP = {};
    const essayByP = {};
    data.singles.forEach((q) => (q.principleIds || []).forEach((pid) => (singleByP[pid] = (singleByP[pid] || 0) + 1)));
    data.multis.forEach((q) => (q.principleIds || []).forEach((pid) => (multiByP[pid] = (multiByP[pid] || 0) + 1)));
    data.essays.forEach((e) => (e.principleIds || []).forEach((pid) => (essayByP[pid] = (essayByP[pid] || 0) + 1)));

    const cards = data.knowledge.principles
      .map((p) => {
        const sCnt = singleByP[p.id] || 0;
        const mCnt = multiByP[p.id] || 0;
        const eCnt = essayByP[p.id] || 0;
        return `
          <article class="principle-card" id="principle-${p.id}">
            <h2 class="principle-title">
              <span class="principle-num">${p.id}</span>
              <span>${esc(p.title)}</span>
            </h2>
            <div class="kb-section-label">核心原理表述</div>
            <p class="kb-prose serif-prose">${renderClozeHtml(p.principleText, state.clozeOn)}</p>

            <div class="kb-section-label">方法论要求与指导意义</div>
            <p class="kb-prose">${renderClozeHtml(p.methodology, state.clozeOn)}</p>

            <div class="kb-template">
              <strong style="color:var(--accent);">大题万能答题套路：</strong>${esc(p.examTemplate)}
            </div>

            <div class="kb-jump-row">
              ${sCnt ? `<button type="button" class="link-chip" data-p-single="${p.id}">练关联单选 (${sCnt})</button>` : ""}
              ${mCnt ? `<button type="button" class="link-chip" data-p-multi="${p.id}">练关联多选 (${mCnt})</button>` : ""}
              ${eCnt ? `<button type="button" class="link-chip" data-p-essay="${p.id}">练关联材料题 (${eCnt})</button>` : ""}
              <button type="button" class="link-chip" data-p-topic="${p.topicId}">查看对应专题</button>
            </div>
          </article>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="stage-inner">
        <div class="page-head">
          <div>
            <h1 class="page-title">马基主要“原理”汇总（17 条必背）</h1>
            <p class="page-desc">开启「挖空背诵」即可遮住核心采分关键词，轻触单个黄框翻开自查，学完直接跳题演练。</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn ${state.clozeOn ? "btn-primary" : "btn-outline"} btn-sm" id="btnToggleCloze">
              ${state.clozeOn ? "挖空背诵：已遮挡" : "开启挖空背诵"}
            </button>
            <button type="button" class="btn btn-soft btn-sm" id="btnSwitchTopics">切换到 15 专题精讲</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="pill-scroll">
            ${data.knowledge.principles
              .map((p) => `<button type="button" class="pill" data-scroll-p="${p.id}">${p.id}. ${esc(p.title.slice(0, 8))}</button>`)
              .join("")}
          </div>
        </div>

        ${cards}
      </div>
    `;

    bindClozeClicks(container);
    container.querySelector("#btnToggleCloze").addEventListener("click", () => {
      state.clozeOn = !state.clozeOn;
      renderPrinciples(container);
    });
    container.querySelector("#btnSwitchTopics").addEventListener("click", () => ui.navigate("topics"));
    container.querySelectorAll("[data-scroll-p]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById(`principle-${btn.getAttribute("data-scroll-p")}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    container.querySelectorAll("[data-p-single]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openQuizWithFilter("single", { principleId: Number(btn.getAttribute("data-p-single")) }));
    });
    container.querySelectorAll("[data-p-multi]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openQuizWithFilter("multi", { principleId: Number(btn.getAttribute("data-p-multi")) }));
    });
    container.querySelectorAll("[data-p-essay]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openEssaysWithFilter({ principleId: Number(btn.getAttribute("data-p-essay")) }));
    });
    container.querySelectorAll("[data-p-topic]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openTopic(Number(btn.getAttribute("data-p-topic"))));
    });

    if (state.highlightPrincipleId) {
      const target = document.getElementById(`principle-${state.highlightPrincipleId}`);
      state.highlightPrincipleId = null;
      if (target) setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
  }

  function renderTopics(container, focusTopicId = null) {
    if (focusTopicId !== null) state.activeTopicId = focusTopicId;

    const singleByT = {};
    const multiByT = {};
    const essayByT = {};
    data.singles.forEach((q) => (singleByT[q.topicId] = (singleByT[q.topicId] || 0) + 1));
    data.multis.forEach((q) => (multiByT[q.topicId] = (multiByT[q.topicId] || 0) + 1));
    data.essays.forEach((e) => (e.topicIds || []).forEach((tid) => (essayByT[tid] = (essayByT[tid] || 0) + 1)));

    const visibleTopics =
      state.activeTopicId > 0
        ? data.knowledge.topics.filter((t) => t.id === state.activeTopicId)
        : data.knowledge.topics;

    container.innerHTML = `
      <div class="stage-inner">
        <div class="page-head">
          <div>
            <h1 class="page-title">15 专题复习知识点精讲</h1>
            <p class="page-desc">严格对照老师 9 页期末复习提纲与 2023 版教材逐条补全 · 支持关键词挖空自测与双向跳题</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn ${state.clozeOn ? "btn-primary" : "btn-outline"} btn-sm" id="btnToggleClozeT">
              ${state.clozeOn ? "挖空背诵：已遮挡" : "开启挖空背诵"}
            </button>
            <button type="button" class="btn btn-soft btn-sm" id="btnSwitchPrinc">切换到 17 核心原理</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="pill-scroll">
            <button type="button" class="pill ${state.activeTopicId === 0 ? "active" : ""}" data-tfilter="0">全部 15 专题</button>
            ${data.knowledge.topics
              .map(
                (t) =>
                  `<button type="button" class="pill ${state.activeTopicId === t.id ? "active" : ""}" data-tfilter="${t.id}">${esc(t.code)}·${esc(t.short || "")}</button>`
              )
              .join("")}
          </div>
        </div>

        ${visibleTopics
          .map((t) => {
            const sCnt = singleByT[t.id] || 0;
            const mCnt = multiByT[t.id] || 0;
            const eCnt = essayByT[t.id] || 0;
            return `
              <article class="topic-card" id="topic-${t.id}">
                <div class="quiz-meta-bar">
                  <span class="badge badge-cobalt">${esc(t.code)}</span>
                  <span class="badge badge-slate">${t.items.length} 个考点</span>
                </div>
                <h2 style="margin:0 0 8px;font-size:19px;">${esc(t.title)}</h2>
                <p style="margin:0 0 14px;font-size:14px;color:var(--ink-secondary);">${esc(t.summary)}</p>

                ${t.items
                  .map(
                    (it) => `
                    <div class="kb-item-block">
                      <h3 class="kb-item-heading">${esc(it.num)}. ${esc(it.heading)}</h3>
                      <ul class="kb-points">
                        ${it.points.map((pt) => `<li>${renderClozeHtml(pt, state.clozeOn)}</li>`).join("")}
                      </ul>
                    </div>`
                  )
                  .join("")}

                <div class="kb-jump-row">
                  ${sCnt ? `<button type="button" class="link-chip" data-t-single="${t.id}">刷本专题单选 (${sCnt})</button>` : ""}
                  ${mCnt ? `<button type="button" class="link-chip" data-t-multi="${t.id}">刷本专题多选 (${mCnt})</button>` : ""}
                  ${eCnt ? `<button type="button" class="link-chip" data-t-essay="${t.id}">看本专题材料题 (${eCnt})</button>` : ""}
                </div>
              </article>
            `;
          })
          .join("")}
      </div>
    `;

    bindClozeClicks(container);
    container.querySelector("#btnToggleClozeT").addEventListener("click", () => {
      state.clozeOn = !state.clozeOn;
      renderTopics(container);
    });
    container.querySelector("#btnSwitchPrinc").addEventListener("click", () => ui.navigate("principles"));
    container.querySelectorAll("[data-tfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTopicId = Number(btn.getAttribute("data-tfilter"));
        renderTopics(container);
      });
    });
    container.querySelectorAll("[data-t-single]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openQuizWithFilter("single", { topicId: Number(btn.getAttribute("data-t-single")) }));
    });
    container.querySelectorAll("[data-t-multi]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openQuizWithFilter("multi", { topicId: Number(btn.getAttribute("data-t-multi")) }));
    });
    container.querySelectorAll("[data-t-essay]").forEach((btn) => {
      btn.addEventListener("click", () => ui.openEssaysWithFilter({ topicId: Number(btn.getAttribute("data-t-essay")) }));
    });
  }

  return { renderPrinciples, renderTopics };
}
