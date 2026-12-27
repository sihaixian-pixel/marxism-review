import { esc } from "./quiz.js";

function stripCloze(text) {
  return String(text || "").replace(/\{\{([^{}]+)\}\}/g, "【$1】");
}

function revSuffix(item) {
  if (item?.revision === "added") return "【新增题】";
  if (item?.revision === "removed") return "【删减题】";
  return "";
}

export function buildPrintDocument({ data, store, sections }) {
  const st = store.getState();
  const parts = [];

  if (sections.principles) {
    parts.push(`<h2>一、马基主要“原理”汇总与答题模板（17 条）</h2>`);
    data.knowledge.principles.forEach((p) => {
      parts.push(`
        <div class="print-card">
          <h3>${p.id}. ${esc(p.title)}</h3>
          <p><strong>【原理内容】</strong>${esc(stripCloze(p.principleText))}</p>
          <p><strong>【方法论】</strong>${esc(stripCloze(p.methodology))}</p>
          <p><strong>【答题套路】</strong>${esc(p.examTemplate)}</p>
        </div>
      `);
    });
  }

  if (sections.hotEssays) {
    const hots = data.essays.filter((e) => e.isRecentHotspot);
    parts.push(`<h2>二、近期热点材料分析题得分要点精编（共 ${hots.length} 题）</h2>`);
    hots.forEach((e) => {
      parts.push(`
        <div class="print-card">
          <h3>材料 #${e.num} · ${esc(e.title)}${revSuffix(e)}（${esc(e.hotspotTag || "热点")}）</h3>
          ${e.subQuestions
            .map(
              (sq) => `
              <p><strong>${esc(sq.label)} ${esc(sq.question)}</strong></p>
              <p>${esc(sq.principleHint)}</p>
              <ol>${sq.keyPoints.map((kp) => `<li>${esc(kp)}</li>`).join("")}</ol>`
            )
            .join("")}
        </div>
      `);
    });
  }

  if (sections.errata) {
    const errs = [...data.singles, ...data.multis].filter((q) => q.errata);
    parts.push(`<h2>三、原题库疑似勘误与防踩坑清单（共 ${errs.length} 题）</h2>`);
    errs.forEach((q) => {
      parts.push(`
        <div class="print-card">
          <h3>${q.type === "single" ? "单选" : "多选"} #${q.num}：${esc(q.stem)}${revSuffix(q)}</h3>
          <p><strong>原题库答案：</strong>${esc(q.officialAnswer)} ｜ <strong>2023 教材核对：</strong>${esc(q.recommendedAnswer)}</p>
          <p><strong>勘误说明：</strong>${esc(q.errata)}</p>
        </div>
      `);
    });
  }

  if (sections.wrongBook) {
    const wrongs = [...data.singles, ...data.multis].filter((q) => st.wrongIds[q.id]);
    parts.push(`<h2>四、个人错题本精编（共 ${wrongs.length} 题）</h2>`);
    if (wrongs.length === 0) {
      parts.push(`<p>当前错题本为空。</p>`);
    } else {
      wrongs.forEach((q) => {
        parts.push(`
          <div class="print-card">
            <h3>${q.type === "single" ? "单选" : "多选"} #${q.num}：${esc(q.stem)}${revSuffix(q)}</h3>
            <p>A. ${esc(q.options.A)} ｜ B. ${esc(q.options.B)} ｜ C. ${esc(q.options.C)} ｜ D. ${esc(q.options.D)}</p>
            <p><strong>答案：</strong>${esc(q.recommendedAnswer)} ｜ <strong>依据：</strong>${esc(q.explanation?.basis)}</p>
          </div>
        `);
      });
    }
  }

  if (sections.topics) {
    parts.push(`<h2>五、15 个专题复习知识点精讲</h2>`);
    data.knowledge.topics.forEach((t) => {
      parts.push(`<h3>${esc(t.code)} ${esc(t.title)}</h3>`);
      t.items.forEach((it) => {
        parts.push(`
          <div class="print-card">
            <p><strong>${esc(it.num)}. ${esc(it.heading)}</strong></p>
            <ul>${it.points.map((pt) => `<li>${esc(stripCloze(pt))}</li>`).join("")}</ul>
          </div>
        `);
      });
    });
  }

  return `
    <div class="print-doc">
      <h1>马克思主义基本原理 · 期末复习精编讲义</h1>
      <div class="print-subtitle">依据《马克思主义基本原理（2023年版）》与 2026 秋季修订题库整理</div>
      ${parts.join("")}
      <div class="print-footer">仅供课程学习复习使用</div>
    </div>
  `;
}
