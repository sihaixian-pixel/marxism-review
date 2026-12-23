# 马克思主义基本原理期末复习与刷题网站 实施计划

> **For agentic workers:** Execute inline task-by-task with TDD and strict verification before completion.

**Goal:** 构建「马克思主义基本原理 · 期末复习与刷题站（by szl）」，完整收录 818 道原题（361 单选 + 351 多选 + 106 材料分析）与 15 专题/17 核心原理精讲，配备 2023 版教材解析、双标勘误、 консерватив 去重精刷、挖空背诵、100 分模拟测验与打印精编，部署至独立 GitHub Pages 并打包单文件离线版。

**Architecture:** Python 脚本从两份原生文本 PDF 无损提取结构化原始数据；通过 `run_workflow` 并行代理按 2023 版教材锚点分批产出全部 818 题解析与 15 专题/17 原理挖空卡片，并经自动化质检脚本全量校验；前端采用零外部 CDN 的原生 HTML/CSS/ES Modules 实现「清明书斋」桌面+移动端自适应体验，构建脚本同步生成单文件离线版 HTML。

**Tech Stack:** Python 3 (`pymupdf`, `pytest`), Vanilla HTML5 + CSS3 + ES Modules, Node.js (核心逻辑单元测试), GitHub CLI (`gh`) + GitHub Pages。

**Spec:** `C:\Users\sinzhilin\.gemini\antigravity\brain\1c1e9f5e-cdd5-4629-87a9-eed7667e4fce\design_spec.md`

## Global Constraints

- 零外部 CDN 依赖（字体、样式、图标全部内联或系统字体栈）。
- 页面加 `<meta name="robots" content="noindex, nofollow">`，仓库名 `marxism-review`，站内及 README 保持去标识化中性命名，署名 `by szl`。
- 不修改现有 `study-hub` 仓库。
- 全部 818 题零缺漏、零截断、零空解析；勘误题保留 `officialAnswer` + `recommendedAnswer` + `errata`；保守去重仅合并实质完全重复题。
- 单选 361 题、多选 351 题、材料 106 题、专题 15 个、核心原理 17 条。

## Review Focus

1. 微信内置浏览器与 `file://` 离线单文件模式兼容性：ES Modules 在 `file://` 下受 CORS 限制，离线单文件构建必须把数据与 JS 合并为非 module 脚本正常执行。
2. 勘误题三种判分模式（双标包容 / 严格原题库 / 严格教材）下，正确率统计、错题本自动收录与模拟考计分的一致性。
3. 模拟测验中多选题“多选或少选均不得分”与材料题 30 分踩点自评滑块/勾选折算总分边界（0–100 分）。
4. 移动端小屏（390px）与深色模式下长题干、长材料段落、选项块与双层固定底栏无遮挡、无横向溢出。
5. `localStorage` 损坏 JSON 或跨设备导入异常 JSON 时的容错恢复（不白屏）。

---

### Task 1: PDF 无损提取、错漏规范化与保守去重脚本
- **Files:** `tests/test_extract.py`, `scripts/extract_pdfs.py`
- **Produces:** `build/raw_single.json` (361), `build/raw_multi.json` (351), `build/raw_essays.json` (106), `build/raw_syllabus.json` (15 topics + 17 principles)
- **Verification:** `pytest tests/test_extract.py -v`

### Task 2: 并行生成全量解析、勘误双标、106 材料题答案与 15 专题/17 原理挖空卡
- **Files:** `scripts/enrich_workflow.py`, `scripts/merge_and_validate.py`, `tests/test_data_integrity.py`
- **Produces:** `data/meta.json`, `data/single.json`, `data/multi.json`, `data/essays.json`, `data/knowledge.json`
- **Verification:** `pytest tests/test_data_integrity.py -v`（覆盖全部 818 题、勘误结构、去重分组、双向关联、15 专题、17 原理非空校验）

### Task 3: 前端核心状态、判分引擎与模拟考引擎（TDD）
- **Files:** `js/store.js`, `js/engine.js`, `tests/test_engine.mjs`
- **Produces:** 状态持久化、导入导出容错、勘误三模式判分、去重过滤、100 分模拟卷生成与自评计分函数
- **Verification:** `node --test tests/test_engine.mjs`

### Task 4: 「清明书斋」UI/CSS 设计系统与交互页面开发
- **Files:** `index.html`, `css/styles.css`, `js/app.js`, `js/quiz.js`, `js/essays.js`, `js/knowledge.js`, `js/print.js`
- **Produces:** 完整响应式刷题、材料分析遮挡自测、专题与原理挖空背诵、全局搜索、深色模式、键盘快捷键、移动端滑动切题、A4 打印精编视图、`by szl` 署名

### Task 5: 离线单文件打包 + 桌面/移动端真浏览器实测
- **Files:** `scripts/build_offline.py`, `dist/马克思主义基本原理期末复习离线版.html`, `tests/test_offline_build.py`
- **Verification:** `pytest tests/test_offline_build.py -v` + 本地 HTTP 服务及浏览器实测桌面 1440×900 与移动 390×844 全部交互与零控制台报错

### Task 6: 独立仓库发布 GitHub Pages 与上线验证
- **Files:** `README.md`, GitHub repo `sihaixian-pixel/marxism-review`
- **Verification:** `gh` 创建仓库并推送 `main`，开启 GitHub Pages，实测公网链接可访问且内容正常渲染
