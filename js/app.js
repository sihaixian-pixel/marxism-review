import { createStore } from "./store.js";
import { globalSearch, matchesTermScope } from "./engine.js";
import { createQuizController, esc, renderRevisionTag } from "./quiz.js";
import { createEssaysController } from "./essays.js";
import { createKnowledgeController } from "./knowledge.js";
import { buildPrintDocument } from "./print.js";

const store = createStore();
let data = null;
let currentView = "home";
let quizCtrl = null;
let essaysCtrl = null;
let kbCtrl = null;
let toastTimer = null;

function toast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  const lbl = isDark ? "切换浅色模式" : "切换深色模式";
  const td = document.getElementById("themeToggleDesktop");
  const tm = document.getElementById("themeToggleMobile");
  if (td) { td.setAttribute("aria-label", lbl); td.setAttribute("title", lbl); }
  if (tm) { tm.setAttribute("aria-label", lbl); tm.setAttribute("title", lbl); }
}

function closeSheet() {
  document.getElementById("sheetDrawer").hidden = true;
  document.getElementById("sheetBackdrop").hidden = true;
}

function openSearch() {
  const modal = document.getElementById("searchModal");
  const backdrop = document.getElementById("searchBackdrop");
  const input = document.getElementById("searchInput");
  backdrop.hidden = false;
  modal.hidden = false;
  setTimeout(() => {
    input.focus();
    input.select();
  }, 20);
}

function closeSearch() {
  document.getElementById("searchModal").hidden = true;
  document.getElementById("searchBackdrop").hidden = true;
}

function openDisclaimer() {
  document.getElementById("disclaimerBackdrop").hidden = false;
  document.getElementById("disclaimerModal").hidden = false;
}

function closeDisclaimer(markAck = true) {
  document.getElementById("disclaimerModal").hidden = true;
  document.getElementById("disclaimerBackdrop").hidden = true;
  if (markAck && !store.getState().settings.disclaimerAck) {
    store.updateSetting("disclaimerAck", true);
  }
}

function updateSidebarStats() {
  if (!data) return;
  const st = store.getState();
  const dedup = st.settings.dedup;
  const termScope = st.settings.termScope || "all";
  const filterPool = (arr) =>
    arr.filter((q) => matchesTermScope(q, termScope) && (termScope === "fall_new" || !dedup || q.isPrimary !== false));
  const sPool = filterPool(data.singles);
  const mPool = filterPool(data.multis);
  const ePool = data.essays.filter((e) => matchesTermScope(e, termScope));
  const objTotal = sPool.length + mPool.length;
  const objDone = [...sPool, ...mPool].filter((q) => st.answers[q.id]).length;
  const pct = objTotal ? Math.round((objDone / objTotal) * 100) : 0;

  const pctEl = document.getElementById("sidebarProgressPct");
  const barEl = document.getElementById("sidebarProgressBar");
  const wrongEl = document.getElementById("navCountWrong");
  const sEl = document.getElementById("navCountSingle");
  const mEl = document.getElementById("navCountMulti");
  const eEl = document.getElementById("navCountEssays");

  if (pctEl) pctEl.textContent = `${pct}%`;
  if (barEl) barEl.style.width = `${pct}%`;
  if (wrongEl) wrongEl.textContent = String(Object.keys(st.wrongIds).length);
  if (sEl) sEl.textContent = String(sPool.length);
  if (mEl) mEl.textContent = String(mPool.length);
  if (eEl) eEl.textContent = String(ePool.length);
}

function syncActiveNav(view) {
  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-view") === view);
  });

  const tabMap = {
    home: "home",
    single: "quiz",
    multi: "quiz",
    mock: "quiz",
    essays: "essays",
    principles: "recite",
    topics: "recite",
    mistakes: "tools",
    tools: "tools",
  };
  const activeTab = tabMap[view] || "home";
  document.querySelectorAll(".mobile-tabbar .tab-item").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === activeTab);
  });

  const titles = {
    home: "马原期末复习",
    single: "单项选择题",
    multi: "多项选择题",
    mock: "模拟测验",
    mistakes: "错题与收藏",
    essays: "材料分析题",
    principles: "17 条核心原理",
    topics: "15 专题精讲",
    tools: "打印与设置",
  };
  const mt = document.getElementById("mobileTitle");
  if (mt) mt.textContent = titles[view] || "马原期末复习";
}

function renderHome(container) {
  const st = store.getState();
  const dedup = st.settings.dedup;
  const termScope = st.settings.termScope || "all";
  const filterPool = (arr) =>
    arr.filter((q) => matchesTermScope(q, termScope) && (termScope === "fall_new" || !dedup || q.isPrimary !== false));
  const sPool = filterPool(data.singles);
  const mPool = filterPool(data.multis);

  const sDone = sPool.filter((q) => st.answers[q.id]).length;
  const mDone = mPool.filter((q) => st.answers[q.id]).length;
  const wrongCnt = Object.keys(st.wrongIds).length;
  const errataCnt = [...data.singles, ...data.multis].filter((q) => q.errata).length;
  const essayMastered = Object.values(st.essayStatus).filter((v) => v === "mastered").length;
  const hotspotCnt = data.essays.filter((e) => e.isRecentHotspot).length;
  const fallNewSingle = data.singles.filter((q) => q.revision === "added").length;
  const fallNewMulti = data.multis.filter((q) => q.revision === "added").length;
  const fallNewEssay = data.essays.filter((e) => e.revision === "added").length;
  const fallNewTotal = fallNewSingle + fallNewMulti + fallNewEssay;
  const scopeLabel =
    termScope === "fall_new" ? "仅练26秋新增" : termScope === "fall" ? "26秋修订版（不含删减）" : dedup ? "已去重精刷" : "全量原题";

  const topicRows = data.meta.topics
    .map((t) => {
      const qs = [...sPool, ...mPool].filter((q) => q.topicId === t.id);
      const done = qs.filter((q) => st.answers[q.id]).length;
      return `
        <button type="button" class="topic-mini-row" data-home-topic="${t.id}">
          <span class="topic-code">${esc(t.code)}</span>
          <span class="topic-mini-name">${esc(t.short || t.title)}</span>
          <span class="topic-mini-stat">${done}/${qs.length} 题</span>
        </button>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="stage-inner-wide">
      <section class="home-hero">
        <div class="home-hero-top">
          <div>
            <h1>马克思主义基本原理 · 期末复习站</h1>
            <p class="home-hero-sub">
              同步 <strong>2026 年秋季学期修订题库</strong>，共收录 <strong>${data.singles.length} 单选 + ${data.multis.length} 多选 + ${data.essays.length} 材料分析题</strong>（较春季新增 ${fallNewTotal} 题、删减 0 题）与 <strong>15 专题 / 17 核心原理</strong>，逐题配备 2023 版教材解析与原题库勘误双标。
            </p>
          </div>
          <span class="badge badge-cobalt">2026秋修订 · 2023版教材</span>
        </div>
        <div class="home-actions">
          <button type="button" class="btn btn-primary" data-home-go="single">继续刷单选题</button>
          <button type="button" class="btn btn-outline" data-home-go="multi">刷多项选择题</button>
          <button type="button" class="btn btn-soft" id="btnHomeFallNew">只刷26秋新增题 (${fallNewTotal})</button>
          <button type="button" class="btn btn-outline" id="btnHomeHotEssays">近期热点材料题 (${hotspotCnt})</button>
          <button type="button" class="btn btn-outline" data-home-go="principles">17 条原理挖空背诵</button>
        </div>
      </section>

      <section class="stat-strip">
        <button type="button" class="stat-cell" data-home-go="single">
          <div class="stat-val">${sDone} <span style="font-size:14px;color:var(--ink-muted);">/ ${sPool.length}</span></div>
          <div class="stat-lbl">单选题进度</div>
          <div class="stat-sub">${scopeLabel}</div>
        </button>
        <button type="button" class="stat-cell" data-home-go="multi">
          <div class="stat-val">${mDone} <span style="font-size:14px;color:var(--ink-muted);">/ ${mPool.length}</span></div>
          <div class="stat-lbl">多选题进度</div>
          <div class="stat-sub">多选少选不得分</div>
        </button>
        <button type="button" class="stat-cell" data-home-go="essays">
          <div class="stat-val">${essayMastered} <span style="font-size:14px;color:var(--ink-muted);">/ ${data.essays.length}</span></div>
          <div class="stat-lbl">材料分析已熟背</div>
          <div class="stat-sub">全量 ${data.essays.length} 题已补齐答案</div>
        </button>
        <button type="button" class="stat-cell" data-home-go="mistakes">
          <div class="stat-val" style="color:${wrongCnt > 0 ? "var(--crimson)" : "var(--green)"};">${wrongCnt}</div>
          <div class="stat-lbl">待清零错题</div>
          <div class="stat-sub">已收藏 ${Object.keys(st.bookmarks).length} 项</div>
        </button>
      </section>

      <div class="home-grid">
        <section class="sheet">
          <div class="section-heading">
            <span>按 15 个专题定向攻克</span>
            <button type="button" class="btn-ghost-sm" data-home-go="topics">看全部精讲</button>
          </div>
          <div class="topic-mini-list">${topicRows}</div>
        </section>

        <section class="sheet">
          <div class="section-heading">
            <span>考前高效率冲刺入口</span>
          </div>
          <div class="quick-feature-list">
            <button type="button" class="quick-link-card" id="btnHomeFallNewCard">
              <div>
                <div class="quick-link-title">2026 秋季修订新增题专练</div>
                <div class="quick-link-desc">单选 ${fallNewSingle} 题（#362–379）+ 多选 ${fallNewMulti} 题（#352–367）+ 材料 ${fallNewEssay} 题（#107–110），删减 0 题</div>
              </div>
              <span class="badge badge-green">新增 ${fallNewTotal} 题</span>
            </button>
            <button type="button" class="quick-link-card" data-home-go="mock">
              <div>
                <div class="quick-link-title">期末全真模拟测验（100 分 · 50 分钟）</div>
                <div class="quick-link-desc">单选 2分×9 + 多选 4分×8 + 材料分析 25分×2（踩点自评）</div>
              </div>
              <span class="badge badge-cobalt">组卷</span>
            </button>
            <button type="button" class="quick-link-card" id="btnHomeErrata">
              <div>
                <div class="quick-link-title">原题库勘误与坑题速查</div>
                <div class="quick-link-desc">集中核对原题库与 2023 版教材有差异的题目，防机考踩坑</div>
              </div>
              <span class="badge badge-crimson">${errataCnt} 题</span>
            </button>
            <button type="button" class="quick-link-card" data-home-go="principles">
              <div>
                <div class="quick-link-title">17 条核心“原理”万能模板</div>
                <div class="quick-link-desc">关键词挖空背诵 + 一键跳对应真题演练</div>
              </div>
              <span class="badge badge-amber">必背</span>
            </button>
            <button type="button" class="quick-link-card" data-home-go="tools">
              <div>
                <div class="quick-link-title">打印精编讲义 & 进度备份</div>
                <div class="quick-link-desc">一键输出 A4 纸质背诵版，支持跨设备导入导出</div>
              </div>
              <span class="badge badge-slate">工具</span>
            </button>
          </div>
        </section>
      </div>

      <footer class="home-footer-sign">
        依据《马克思主义基本原理（2023年版）》与 2026 秋季修订题库整理 · 本地自动保存进度，分享给同学互不干扰 ·
        <button type="button" class="disclaimer-link" id="openDisclaimerHome">使用说明与免责声明</button> ·
        <a class="disclaimer-link" href="https://github.com/sihaixian-pixel/marxism-review" target="_blank" rel="noopener noreferrer">GitHub 仓库（欢迎点 ★ Star）</a>
      </footer>
    </div>
  `;

  container.querySelectorAll("[data-home-go]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.getAttribute("data-home-go")));
  });
  const openFallNew = () => {
    quizCtrl.openQuiz("single", { termScope: "fall_new", status: "all" });
    navigate("single", { skipReset: true });
    toast("已切至「仅练 2026 秋季新增题」（可随时切回全部题库）");
  };
  container.querySelector("#btnHomeFallNew")?.addEventListener("click", openFallNew);
  container.querySelector("#btnHomeFallNewCard")?.addEventListener("click", openFallNew);
  container.querySelector("#btnHomeHotEssays").addEventListener("click", () => {
    essaysCtrl.openEssay({ filterMode: "hotspot", principleId: 0, topicId: 0, essayId: null });
    navigate("essays", { skipReset: true });
  });
  container.querySelector("#btnHomeErrata").addEventListener("click", () => {
    const sErr = data.singles.some((q) => q.errata);
    quizCtrl.openQuiz(sErr ? "single" : "multi", { termScope: "all", status: "errata" });
    navigate(sErr ? "single" : "multi", { skipReset: true });
  });
  container.querySelectorAll("[data-home-topic]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tid = Number(btn.getAttribute("data-home-topic"));
      quizCtrl.openQuiz("single", { topicId: tid, status: "all" });
      navigate("single", { skipReset: true });
    });
  });
  container.querySelector("#openDisclaimerHome")?.addEventListener("click", openDisclaimer);
}

function renderMistakes(container) {
  const st = store.getState();
  const wrongSingles = data.singles.filter((q) => st.wrongIds[q.id]);
  const wrongMultis = data.multis.filter((q) => st.wrongIds[q.id]);
  const bookmarkedObj = [...data.singles, ...data.multis].filter((q) => st.bookmarks[q.id]);
  const bookmarkedEssays = data.essays.filter((e) => st.bookmarks[e.id]);

  const renderList = (items, isWrong) => {
    if (!items.length) return `<p style="font-size:14px;color:var(--ink-muted);margin:8px 0;">暂无记录。</p>`;
    return items
      .map(
        (q) => `
        <div class="setting-row">
          <button type="button" style="text-align:left;flex:1;min-width:0;" data-jump-obj="${q.id}" data-jump-type="${q.type}">
            <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px;">
              <span class="badge ${isWrong ? "badge-crimson" : "badge-amber"}">${q.type === "single" ? "单选" : "多选"} #${q.num}</span>
              ${q.errata ? `<span class="badge badge-crimson">勘误</span>` : ""}
              <span class="badge badge-green">答案：${esc(q.recommendedAnswer)}</span>
            </div>
            <div style="font-size:14.5px;color:var(--ink-primary);">${esc(q.stem)}${renderRevisionTag(q)}</div>
          </button>
          ${
            isWrong
              ? `<button type="button" class="btn-ghost-sm" data-clear-wrong="${q.id}" style="color:var(--green);flex-shrink:0;">移出</button>`
              : ""
          }
        </div>`
      )
      .join("");
  };

  container.innerHTML = `
    <div class="stage-inner">
      <div class="page-head">
        <div>
          <h1 class="page-title">错题本与收藏夹</h1>
          <p class="page-desc">做错的客观题会自动汇总于此，点击题目可直接跳转复盘并重新作答。</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-home-go="tools">打印与设置</button>
          ${
            wrongSingles.length > 0
              ? `<button type="button" class="btn btn-primary btn-sm" id="btnDrillWrongSingle">刷单选错题 (${wrongSingles.length})</button>`
              : ""
          }
          ${
            wrongMultis.length > 0
              ? `<button type="button" class="btn btn-primary btn-sm" id="btnDrillWrongMulti">刷多选错题 (${wrongMultis.length})</button>`
              : ""
          }
        </div>
      </div>

      <section class="sheet">
        <h3 class="section-heading">单选错题 (${wrongSingles.length})</h3>
        ${renderList(wrongSingles, true)}
      </section>

      <section class="sheet">
        <h3 class="section-heading">多选错题 (${wrongMultis.length})</h3>
        ${renderList(wrongMultis, true)}
      </section>

      <section class="sheet">
        <h3 class="section-heading">已收藏的客观题 (${bookmarkedObj.length})</h3>
        ${renderList(bookmarkedObj, false)}
      </section>

      <section class="sheet">
        <h3 class="section-heading">已收藏的材料分析题 (${bookmarkedEssays.length})</h3>
        ${
          bookmarkedEssays.length === 0
            ? `<p style="font-size:14px;color:var(--ink-muted);margin:8px 0;">暂无收藏的材料分析题。</p>`
            : bookmarkedEssays
                .map(
                  (e) => `
                  <div class="setting-row">
                    <button type="button" style="text-align:left;flex:1;" data-jump-essay="${e.id}">
                      <span class="badge badge-cobalt">材料 #${e.num}</span>
                      <span style="margin-left:8px;font-weight:600;">${esc(e.title)}${renderRevisionTag(e)}</span>
                    </button>
                  </div>`
                )
                .join("")
        }
      </section>
    </div>
  `;

  container.querySelectorAll("[data-home-go]").forEach((b) => b.addEventListener("click", () => navigate(b.getAttribute("data-home-go"))));
  container.querySelector("#btnDrillWrongSingle")?.addEventListener("click", () => {
    quizCtrl.openQuiz("single", { status: "wrong" });
    navigate("single", { skipReset: true });
  });
  container.querySelector("#btnDrillWrongMulti")?.addEventListener("click", () => {
    quizCtrl.openQuiz("multi", { status: "wrong" });
    navigate("multi", { skipReset: true });
  });
  container.querySelectorAll("[data-jump-obj]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tp = btn.getAttribute("data-jump-type");
      quizCtrl.openQuiz(tp, { questionId: btn.getAttribute("data-jump-obj") });
      navigate(tp, { skipReset: true });
    });
  });
  container.querySelectorAll("[data-jump-essay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      essaysCtrl.openEssay({ essayId: btn.getAttribute("data-jump-essay") });
      navigate("essays", { skipReset: true });
    });
  });
  container.querySelectorAll("[data-clear-wrong]").forEach((btn) => {
    btn.addEventListener("click", () => {
      store.removeWrong(btn.getAttribute("data-clear-wrong"));
      toast("已移出错题本");
      renderMistakes(container);
    });
  });
}

function renderTools(container) {
  const st = store.getState();
  const gm = st.settings.gradingMode;
  const wrongCnt = Object.keys(st.wrongIds).length;
  const errataCnt = [...data.singles, ...data.multis].filter((q) => q.errata).length;

  container.innerHTML = `
    <div class="stage-inner">
      <div class="page-head">
        <div>
          <h1 class="page-title">打印精编、判分设置与备份</h1>
          <p class="page-desc">把核心原理或错题本一键排成干净 A4 黑白讲义打印，或跨设备导入导出学习进度。</p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-home-go="mistakes">查看错题与收藏 (${wrongCnt})</button>
      </div>

      <section class="sheet">
        <h3 class="section-heading">一键打印 / 另存为 PDF 精编讲义</h3>
        <p style="font-size:13.5px;color:var(--ink-secondary);margin:-6px 0 12px;">
          勾选想打印的内容，点击按钮后会调用浏览器打印并自动排版为干净黑白 A4 页面（可选择“另存为 PDF”带到平板或打印店）。
        </p>
        <label class="self-grade-item"><input type="checkbox" id="prPrinciples" checked /><span>17 条马基核心“原理”与大题万能答题模板</span></label>
        <label class="self-grade-item"><input type="checkbox" id="prHotEssays" checked /><span>近期热点押题材料分析得分要点（2022–2026 时政重点）</span></label>
        <label class="self-grade-item"><input type="checkbox" id="prErrata" checked /><span>原题库疑似勘误与机考防踩坑清单（${errataCnt} 题）</span></label>
        <label class="self-grade-item"><input type="checkbox" id="prWrong" ${wrongCnt > 0 ? "checked" : ""} /><span>我的个人错题本（当前 ${wrongCnt} 题）</span></label>
        <label class="self-grade-item"><input type="checkbox" id="prTopics" /><span>15 个专题完整知识点精讲（内容较详尽，约 15–20 页）</span></label>
        <div style="margin-top:16px;">
          <button type="button" class="btn btn-primary" id="btnDoPrint">生成讲义并打印 / 导出 PDF</button>
        </div>
      </section>

      <section class="sheet">
        <h3 class="section-heading">刷题与判分偏好</h3>
        <div class="setting-row">
          <div>
            <div class="setting-title">练习题库范围（学期版本）</div>
            <div class="setting-desc">可切换练习全部题库、2026 秋季修订版（不含删减）或仅练 2026 秋季新增题（单选 18 + 多选 16 + 材料 4）</div>
          </div>
          <select class="select-ctrl" id="selTermScopeTools" aria-label="练习题库范围">
            <option value="all" ${(st.settings.termScope || "all") === "all" ? "selected" : ""}>全部题库（共 ${data.singles.length + data.multis.length + data.essays.length} 题）</option>
            <option value="fall_new" ${(st.settings.termScope || "all") === "fall_new" ? "selected" : ""}>仅练 26 秋新增题（38 题）</option>
            <option value="fall" ${(st.settings.termScope || "all") === "fall" ? "selected" : ""}>26 秋修订版（不含删减）</option>
          </select>
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">勘误题判分标准</div>
            <div class="setting-desc">针对原题库与 2023 版教材答案存在分歧的题目，决定如何判正误</div>
          </div>
          <select class="select-ctrl" id="selGradingMode" aria-label="勘误题判分标准">
            <option value="dual" ${gm === "dual" ? "selected" : ""}>双标包容（默认，选原答案或教材答案均提示并算对）</option>
            <option value="official" ${gm === "official" ? "selected" : ""}>严格按原题库（机考防踩坑）</option>
            <option value="textbook" ${gm === "textbook" ? "selected" : ""}>严格按 2023 版教材</option>
          </select>
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">答对自动跳下一题（单选 / 多选通用）</div>
            <div class="setting-desc">选对自动进入下一题，做错或遇到含勘误提示的题目则停在当前页并展开解析</div>
          </div>
          <input type="checkbox" id="chkToolsAutoAdv" ${st.settings.autoAdvance ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--accent);" />
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">护眼深海夜读模式</div>
            <div class="setting-desc">宿舍熄灯后刷题柔和不刺眼</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btnToolsTheme">${st.settings.theme === "dark" ? "切回日间模式" : "开启深色模式"}</button>
        </div>
      </section>

      <section class="sheet">
        <h3 class="section-heading">学习进度备份与跨设备同步</h3>
        <div class="setting-row">
          <div>
            <div class="setting-title">导出学习进度（JSON）</div>
            <div class="setting-desc">包含全部作答记录、错题本、收藏夹、大题熟背标记与模拟成绩</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btnExportProgress">导出文件</button>
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">导入恢复学习进度</div>
            <div class="setting-desc">将手机或电脑导出的 JSON 进度文件导入当前浏览器</div>
          </div>
          <label class="btn btn-outline btn-sm" style="cursor:pointer;">
            选择文件
            <input type="file" id="inputImportProgress" accept=".json,application/json" hidden />
          </label>
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">仅清空客观题作答记录（方便二刷）</div>
            <div class="setting-desc">清空全部单选/多选作答进度与错题本，但保留你的收藏夹、大题熟背状态与模拟成绩</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btnResetObjOnly">清空客观题</button>
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">一键清空全部本地记录</div>
            <div class="setting-desc">重置当前浏览器的全部作答、错题本、收藏夹、大题标记与模拟记录（不影响其他同学）</div>
          </div>
          <button type="button" class="btn btn-danger-outline btn-sm" id="btnResetAll">全部清空</button>
        </div>
      </section>

      <section class="sheet">
        <div class="section-heading">
          <span>功能说明与免责声明</span>
          <button type="button" class="btn-ghost-sm" id="btnOpenDisclaimerTools">弹窗查看</button>
        </div>
        <div class="disclaimer-section-title">核心功能小指南</div>
        <ul class="disclaimer-guide-list">
          <li><strong>2026 秋季修订标注与范围切换：</strong>本次修订较春季共新增 38 题（单选 #362–379 共 18 题、多选 #352–367 共 16 题、材料 #107–110 共 4 题），删减 0 题；题干后方带 <strong>新增题 / 删减题</strong> 标签，可在刷题页、材料题页与模拟考自由切换「全部题库」「仅练26秋新增」或「26秋修订版（不含删减）」。</li>
          <li><strong>答对自动跳题（默认开启）：</strong>单选、多选通用——选对时绿标轻提示并自动切到下一题，<strong>做错时停在当前题并展开完整解析</strong>，同时自动收进错题本（刷题页顶栏可随时开关）。</li>
          <li><strong>去重精刷：</strong>自动合并题库中题干与选项完全重复的原题（单选 379→371 题，多选 367→361 题），不隐藏含不同干扰项的变式题；需要按原题号核对时关闭即可。</li>
          <li><strong>背题模式：</strong>开启后直接高亮正确答案并展开教材解析，不用逐题点选，适合考前速览。</li>
          <li><strong>勘误题（双标提醒）：</strong>对原题库与 2023 版教材答案有分歧的题目同时标出原答案（防机考踩坑）与教材核对建议。</li>
          <li><strong>挖空背诵与模拟考：</strong>17 条原理与 15 专题支持一键遮挡关键词自测；模拟测验默认按单选 2 分×9 + 多选 4 分×8 + 材料题 25 分×2 = 100 分（限时 50 分钟）组卷。</li>
        </ul>
        <div class="disclaimer-section-title">免责声明与数据说明</div>
        <ol class="disclaimer-list">
          <li><strong>学习用途：</strong>本站由个人整理制作，仅作为《马克思主义基本原理》期末复习辅助工具供同学交流使用，非学校或教研室官方发布，不作任何商业用途。</li>
          <li><strong>内容与答案说明：</strong>客观题题干及原答案依据课程练习题库录入；逐题解析、110 道材料分析题参考答案、知识点精讲及勘误提示均对照《马克思主义基本原理（2023年版）》并结合 AI 辅助核校生成，虽已尽力核对，仍难免存在疏漏或与课堂表述略有出入之处。<strong>复习与作答请一切以统编教材、课堂讲授及正式考试标准为准</strong>；标有“勘误提醒”的题目已同时保留原题库答案与教材核对建议，请结合机考实际自行甄别。</li>
          <li><strong>隐私、独立存储与清空：</strong>本站为纯静态页面，不注册、不上传任何个人数据。每个人的进度均保存在各自设备浏览器本地，同学间完全独立、同设备再次打开自动续接；清理缓存会重置本地进度，可在本页随时导出 JSON 备份或清空重刷。</li>
          <li><strong>纠错与调整：</strong>如发现题目错漏或解析不妥欢迎联系作者修正；若涉及版权或其他不便公开之处，告知后将第一时间调整或下线。</li>
        </ol>
      </section>

      <section class="sheet">
        <div class="section-heading">
          <span>更新日志</span>
          <span class="badge badge-cobalt">当前 v1.2.0</span>
        </div>
        <div class="kb-item-block" style="padding-top:4px;">
          <h4 class="kb-item-heading" style="font-size:14.5px;">v1.2.0（2026-12-27）</h4>
          <ul class="kb-points" style="font-size:13.8px;">
            <li><strong>同步 2026 年秋季学期修订题库（总题量 818 → 856 题）：</strong>经与春季版逐题无损比对，原有 818 题全部保留（<strong>删减题 0 道</strong>），末尾纯新增 <strong>38 题</strong>（单选 #362–379 共 18 题、多选 #352–367 共 16 题、材料分析 #107–110 共 4 题）。</li>
            <li><strong>补齐全部 38 道新增题解析与勘误核校：</strong>逐题编写 2023 版教材依据与选项排错，补齐 4 道 2026 年最新时政材料题参考答案（正确政绩观、“十五五”规划纲要文旅与 AI 治理、二十届四中全会与经济工作）；同时校出新增单选 <code>#369</code> 教材勘误双标（原答案 B vs 教材 C）及答案页 <code>375-379</code> 印刷错位。</li>
            <li><strong>新增题干后方「新增题 / 删减题」标签与学期范围切换：</strong>单选、多选、材料题、模拟考及设置页全面支持切换「全部题库」「仅练26秋新增」与「26秋修订版（不含删减）」，并保留删减题标注机制以备后续修订。</li>
          </ul>
        </div>
        <div class="kb-item-block">
          <h4 class="kb-item-heading" style="font-size:14.5px;">v1.1.0（2026-12-27）</h4>
          <ul class="kb-points" style="font-size:13.8px;">
            <li><strong>新增「答对自动跳题 / 答错停看解析」（默认开启，单选与多选通用）：</strong>选对后绿标轻提示并自动进入下一题；做错后自动停留在当前题并完整展开教材解析、同步收入错题本；含勘误提醒题仍停留提示防踩坑。</li>
            <li><strong>优化「未做」筛选体验：</strong>在「未做」筛选下做错题目时不再被立即移出列表，可从容看完解析后再手动进入下一题；刷题页顶栏新增「答对跳题 开/关」快捷切换按钮（桌面端与手机端均可见）。</li>
          </ul>
        </div>
        <div class="kb-item-block">
          <h4 class="kb-item-heading" style="font-size:14.5px;">v1.0.0（2026-12-23）</h4>
          <ul class="kb-points" style="font-size:13.8px;">
            <li>首版发布：收录 361 单选 + 351 多选 + 106 材料分析题全量解析与答案、15 专题精讲与 17 核心原理挖空背诵、50 分钟真实期末配比模拟测验、原题库双标勘误、A4 打印精编讲义及单文件离线版。</li>
          </ul>
        </div>
      </section>

      <section class="sheet" style="text-align:center;">
        <div style="font-weight:700;font-size:15px;">马克思主义基本原理 · 期末复习与刷题站</div>
        <div style="font-size:13px;color:var(--ink-secondary);margin-top:6px;">
          依据《马克思主义基本原理（2023年版）》与全量练习题库精校整理
        </div>
        <div style="margin-top:12px;">
          <a class="btn btn-outline btn-sm" href="https://github.com/sihaixian-pixel/marxism-review" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
            ★ 前往 GitHub 点亮 Star 支持
          </a>
        </div>
      </section>
    </div>
  `;

  container.querySelectorAll("[data-home-go]").forEach((b) => b.addEventListener("click", () => navigate(b.getAttribute("data-home-go"))));

  container.querySelector("#btnDoPrint").addEventListener("click", () => {
    const sections = {
      principles: container.querySelector("#prPrinciples").checked,
      hotEssays: container.querySelector("#prHotEssays").checked,
      errata: container.querySelector("#prErrata").checked,
      wrongBook: container.querySelector("#prWrong").checked,
      topics: container.querySelector("#prTopics").checked,
    };
    if (!Object.values(sections).some(Boolean)) {
      toast("请至少勾选一项要打印的内容");
      return;
    }
    const pr = document.getElementById("printRoot");
    pr.innerHTML = buildPrintDocument({ data, store, sections });
    window.print();
  });

  container.querySelector("#selTermScopeTools")?.addEventListener("change", (ev) => {
    store.updateSetting("termScope", ev.target.value);
    updateSidebarStats();
    toast("已更新练习题库范围");
  });

  container.querySelector("#selGradingMode").addEventListener("change", (ev) => {
    store.updateSetting("gradingMode", ev.target.value);
    toast("已更新勘误题判分标准");
  });

  container.querySelector("#chkToolsAutoAdv")?.addEventListener("change", (ev) => {
    store.updateSetting("autoAdvance", ev.target.checked);
    toast(ev.target.checked ? "已开启：答对自动跳下一题，答错停看解析" : "已关闭自动跳题");
  });

  container.querySelector("#btnToolsTheme").addEventListener("click", () => {
    const next = store.getState().settings.theme === "dark" ? "light" : "dark";
    store.updateSetting("theme", next);
    applyTheme(next);
    renderTools(container);
  });

  container.querySelector("#btnExportProgress").addEventListener("click", () => {
    const blob = new Blob([store.exportJSON()], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `马原复习进度_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    toast("已导出学习进度文件");
  });

  container.querySelector("#inputImportProgress").addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const ok = store.importJSON(text);
    if (ok) {
      applyTheme(store.getState().settings.theme);
      updateSidebarStats();
      toast("进度导入成功");
      renderTools(container);
    } else {
      toast("文件格式无效，导入失败");
    }
  });

  container.querySelector("#btnResetObjOnly")?.addEventListener("click", () => {
    if (!window.confirm("确定清空全部单选题和多选题的作答记录与错题本吗？（收藏夹和大题熟背标记将保留）")) return;
    store.clearAnswersByType("all");
    updateSidebarStats();
    toast("已清空客观题作答记录，可以重新刷题");
    renderTools(container);
  });

  container.querySelector("#btnResetAll").addEventListener("click", () => {
    if (!window.confirm("确定清空当前浏览器的全部刷题记录、错题本与收藏吗？建议先导出备份。")) return;
    store.resetProgress();
    updateSidebarStats();
    toast("已清空本地进度");
    renderTools(container);
  });
  container.querySelector("#btnOpenDisclaimerTools")?.addEventListener("click", openDisclaimer);
}

function navigate(view, opts = {}) {
  if (!data) return;
  if (currentView === "mock" && view !== "mock") {
    quizCtrl?.stopTimer();
  }
  quizCtrl?.cancelAutoAdvance?.();
  currentView = view;
  syncActiveNav(view);
  const stage = document.getElementById("mainStage");

  if (view === "home") {
    renderHome(stage);
  } else if (view === "single" || view === "multi") {
    if (!opts.skipReset) quizCtrl.openQuiz(view);
    quizCtrl.renderQuizView(stage);
  } else if (view === "mock") {
    quizCtrl.renderMockView(stage);
  } else if (view === "mistakes") {
    renderMistakes(stage);
  } else if (view === "essays") {
    if (!opts.skipReset) essaysCtrl.openEssay({ essayId: null });
    essaysCtrl.render(stage);
  } else if (view === "principles") {
    kbCtrl.renderPrinciples(stage, opts.principleId || null);
  } else if (view === "topics") {
    kbCtrl.renderTopics(stage, "topicId" in opts ? opts.topicId : 0);
  } else if (view === "tools") {
    renderTools(stage);
  }

  updateSidebarStats();
  window.scrollTo({ top: 0 });
}

function renderSearchResults(rawQuery) {
  const box = document.getElementById("searchResults");
  if (!rawQuery.trim()) {
    const totalAll = data ? data.singles.length + data.multis.length + data.essays.length : 856;
    box.innerHTML = `<div class="search-empty-hint">支持跨全站 ${totalAll} 道原题、15 个专题与 17 条核心原理瞬时定位。试试输入 <code>单选369</code>、<code>材料107</code>、<code>正确政绩观</code> 或 <code>新质生产力</code>。</div>`;
    return;
  }
  const res = globalSearch(data, rawQuery, 10);
  const total = res.singles.length + res.multis.length + res.essays.length + res.principles.length + res.topics.length;
  if (total === 0) {
    box.innerHTML = `<div class="search-empty-hint">没有找到与「${esc(rawQuery)}」相关的内容，试试更短的关键词。</div>`;
    return;
  }

  let html = "";
  if (res.principles.length) {
    html += `<div class="search-group-title">核心原理 (${res.principles.length})</div>`;
    html += res.principles
      .map((p) => `<button type="button" class="search-hit" data-sr-type="principle" data-sr-id="${p.id}"><span class="search-hit-id">原理${p.id}</span><span class="search-hit-txt">${esc(p.title)}</span></button>`)
      .join("");
  }
  if (res.topics.length) {
    html += `<div class="search-group-title">复习专题 (${res.topics.length})</div>`;
    html += res.topics
      .map((t) => `<button type="button" class="search-hit" data-sr-type="topic" data-sr-id="${t.id}"><span class="search-hit-id">${esc(t.code)}</span><span class="search-hit-txt">${esc(t.title)}</span></button>`)
      .join("");
  }
  if (res.singles.length) {
    html += `<div class="search-group-title">单选题 (${res.singles.length})</div>`;
    html += res.singles
      .map((q) => `<button type="button" class="search-hit" data-sr-type="single" data-sr-id="${q.id}"><span class="search-hit-id">单选#${q.num}</span><span class="search-hit-txt">${esc(q.stem)}</span>${renderRevisionTag(q)}</button>`)
      .join("");
  }
  if (res.multis.length) {
    html += `<div class="search-group-title">多选题 (${res.multis.length})</div>`;
    html += res.multis
      .map((q) => `<button type="button" class="search-hit" data-sr-type="multi" data-sr-id="${q.id}"><span class="search-hit-id">多选#${q.num}</span><span class="search-hit-txt">${esc(q.stem)}</span>${renderRevisionTag(q)}</button>`)
      .join("");
  }
  if (res.essays.length) {
    html += `<div class="search-group-title">材料分析题 (${res.essays.length})</div>`;
    html += res.essays
      .map((e) => `<button type="button" class="search-hit" data-sr-type="essay" data-sr-id="${e.id}"><span class="search-hit-id">材料#${e.num}</span><span class="search-hit-txt">${esc(e.title)}</span>${renderRevisionTag(e)}</button>`)
      .join("");
  }

  box.innerHTML = html;
  box.querySelectorAll(".search-hit").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tp = btn.getAttribute("data-sr-type");
      const id = btn.getAttribute("data-sr-id");
      closeSearch();
      if (tp === "single" || tp === "multi") {
        quizCtrl.openQuiz(tp, { questionId: id });
        navigate(tp, { skipReset: true });
      } else if (tp === "essay") {
        essaysCtrl.openEssay({ termScope: "all", filterMode: "all", principleId: 0, topicId: 0, essayId: id });
        navigate("essays", { skipReset: true });
      } else if (tp === "principle") {
        navigate("principles", { principleId: Number(id) });
      } else if (tp === "topic") {
        navigate("topics", { topicId: Number(id) });
      }
    });
  });
}

async function loadDataset() {
  if (typeof window !== "undefined" && window.__OFFLINE_DATA__) {
    return window.__OFFLINE_DATA__;
  }
  const [meta, singles, multis, essays, knowledge] = await Promise.all([
    fetch("./data/meta.json").then((r) => r.json()),
    fetch("./data/single.json").then((r) => r.json()),
    fetch("./data/multi.json").then((r) => r.json()),
    fetch("./data/essays.json").then((r) => r.json()),
    fetch("./data/knowledge.json").then((r) => r.json()),
  ]);
  return { meta, singles, multis, essays, knowledge };
}

async function boot() {
  applyTheme(store.getState().settings.theme);

  const ui = {
    navigate,
    toast,
    closeSheet,
    openTopic(tid) {
      navigate("topics", { topicId: tid });
    },
    openPrinciple(pid) {
      navigate("principles", { principleId: pid });
    },
    openQuizWithFilter(mode, opts) {
      quizCtrl.openQuiz(mode, { termScope: "all", ...opts });
      navigate(mode, { skipReset: true });
    },
    openEssaysWithFilter(opts) {
      essaysCtrl.openEssay({ termScope: "all", filterMode: "all", principleId: 0, topicId: 0, essayId: null, ...opts });
      navigate("essays", { skipReset: true });
    },
  };

  try {
    data = await loadDataset();
  } catch (err) {
    document.getElementById("mainStage").innerHTML = `
      <div class="stage-inner"><div class="sheet empty-state">
        <h3>题库数据加载失败</h3>
        <p>如果你是直接双击本地 index.html 打开，浏览器会拦截本地文件读取，请改用公网链接或直接打开 <code>dist/马克思主义基本原理期末复习离线版.html</code>。</p>
      </div></div>`;
    return;
  }

  quizCtrl = createQuizController({ data, store, ui });
  essaysCtrl = createEssaysController({ data, store, ui });
  kbCtrl = createKnowledgeController({ data, store, ui });

  store.subscribe(() => updateSidebarStats());

  // Bind navigation
  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.getAttribute("data-view")));
  });

  document.querySelectorAll(".mobile-tabbar .tab-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-tab");
      if (tab === "home") navigate("home");
      else if (tab === "quiz") navigate(currentView === "multi" ? "multi" : "single");
      else if (tab === "essays") navigate("essays");
      else if (tab === "recite") navigate(currentView === "topics" ? "topics" : "principles");
      else if (tab === "tools") navigate("tools");
    });
  });

  // Theme toggles
  const toggleTheme = () => {
    const next = store.getState().settings.theme === "dark" ? "light" : "dark";
    store.updateSetting("theme", next);
    applyTheme(next);
  };
  document.getElementById("themeToggleDesktop")?.addEventListener("click", toggleTheme);
  document.getElementById("themeToggleMobile")?.addEventListener("click", toggleTheme);

  // Sheet drawer close
  document.getElementById("closeSheetBtn")?.addEventListener("click", closeSheet);
  document.getElementById("sheetBackdrop")?.addEventListener("click", closeSheet);

  // Search modal
  document.getElementById("openSearchDesktop")?.addEventListener("click", openSearch);
  document.getElementById("openSearchMobile")?.addEventListener("click", openSearch);
  document.getElementById("closeSearchBtn")?.addEventListener("click", closeSearch);
  document.getElementById("searchBackdrop")?.addEventListener("click", closeSearch);
  document.getElementById("searchInput")?.addEventListener("input", (e) => renderSearchResults(e.target.value));

  // Disclaimer modal bindings
  document.getElementById("openDisclaimerSidebar")?.addEventListener("click", openDisclaimer);
  document.getElementById("openDisclaimerMobile")?.addEventListener("click", openDisclaimer);
  document.getElementById("ackDisclaimerBtn")?.addEventListener("click", () => closeDisclaimer(true));
  document.getElementById("closeDisclaimerX")?.addEventListener("click", () => closeDisclaimer(true));
  document.getElementById("disclaimerBackdrop")?.addEventListener("click", () => closeDisclaimer(true));

  // Global keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const modalOpen = !document.getElementById("searchModal").hidden;
    const sheetOpen = !document.getElementById("sheetDrawer").hidden;
    const discOpen = !document.getElementById("disclaimerModal").hidden;
    if (e.key === "Escape") {
      if (discOpen) closeDisclaimer(true);
      if (modalOpen) closeSearch();
      if (sheetOpen) closeSheet();
      return;
    }
    const tag = (e.target?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.key === "Enter" && (tag === "button" || tag === "a")) return;
    if (e.key === "/") {
      e.preventDefault();
      openSearch();
      return;
    }
    if (!modalOpen && !sheetOpen && !discOpen && (currentView === "single" || currentView === "multi")) {
      quizCtrl.handleKeyDown(e, document.getElementById("mainStage"));
    }
  });

  updateSidebarStats();
  navigate("home");

  // Auto-open disclaimer once on first visit
  if (!store.getState().settings.disclaimerAck) {
    openDisclaimer();
  }
}

boot();
