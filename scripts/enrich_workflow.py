"""Dynamic run_workflow script to enrich all 818 Marxism questions + 15 topics + 17 principles."""

import asyncio
import json
import re
from pathlib import Path

ROOT = Path(r"C:\Users\sinzhilin\.gemini\antigravity\scratch\marxism-review")
BUILD = ROOT / "build"
ENRICHED = BUILD / "enriched"
ENRICHED.mkdir(parents=True, exist_ok=True)

RAW_SINGLE = json.loads((BUILD / "raw_single.json").read_text(encoding="utf-8"))
RAW_MULTI = json.loads((BUILD / "raw_multi.json").read_text(encoding="utf-8"))
RAW_ESSAYS = json.loads((BUILD / "raw_essays.json").read_text(encoding="utf-8"))
RAW_SYLLABUS = json.loads((BUILD / "raw_syllabus.json").read_text(encoding="utf-8"))

TOPICS_REF = "\n".join(f"{t['id']}. {t['code']} {t['title']}" for t in RAW_SYLLABUS["topics"])
PRINCIPLES_REF = "\n".join(f"{p['id']}. {p['title']}" for p in RAW_SYLLABUS["principles"])

ANCHOR_2023 = f"""
【权威基准：《马克思主义基本原理（2023年版）》】
15个专题编号对照：
{TOPICS_REF}

17条主要“原理”编号对照：
{PRINCIPLES_REF}

2023版教材核心修订与关键提法锚点：
- 马克思主义基本特征：科学性、人民性、实践性、发展性；一句话概括为科学性与革命性的统一（人民性、实践性、发展性集中体现为革命性）。
- 马克思主义中国化时代化三次伟大飞跃：毛泽东思想（第一次）、中国特色社会主义理论体系（新的飞跃）、习近平新时代中国特色社会主义思想（新的飞跃）；“两个结合”（同中国具体实际相结合、同中华优秀传统文化相结合）。
- 实践的三个基本特征：客观实在性、自觉能动性、社会历史性；四种基本形式：物质生产实践（最基本）、社会政治实践、科学文化实践、虚拟实践（当代新形式）。
- 人工智能：实质是对人脑组织结构与思维运行机制的模仿，是人的意识能动性的特殊表现，是人的本质力量的对象化、现实化；不真正具备人类意识（缺乏情感信念意志、社会属性、自主创造性），不能代替以知情意统一为基础的整体决策。
- 价值的基本特性：主体性、客观性、多维性、社会历史性；价值评价最高标准：是否推动社会历史进步、符合社会发展趋势，维护和满足最广大人民的需要和根本利益。
- 唯物史观“两个划分”与“两个归结”：从社会生活中划分出经济领域，从一切社会关系中划分出生产关系；将一切社会关系归结为生产关系，将生产关系归结为生产力的发展。
- 人的发展的三个阶段：人的依赖关系阶段、以物的依赖关系为基础的人的独立性阶段、自由个性阶段。
- 资本主义新变化：二战后国家资本所有制与法人资本所有制兴起；2008年国际金融危机暴露经济发展失调、政治体制失灵、社会融合机制失效；新变化实质未改变资本主义私有制和剥削本质。
- 科学社会主义基本原则：涵盖“两个必然”（《共产党宣言》）、无产阶级历史使命与革命、公有制基础组织生产满足全体社会成员需要、有计划指导调节与按劳分配、人与自然和谐共生、社会主义先进文化、无产阶级政党领导、解放发展生产力实现共同富裕、向共产主义过渡；“两个决不会”（《〈政治经济学批判〉序言》）。
- 共产主义根本特征与根本价值目标：实现人的自由而全面的发展。
"""

MCQ_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "topicId": {"type": "integer", "minimum": 1, "maximum": 15},
                    "principleIds": {"type": "array", "items": {"type": "integer", "minimum": 1, "maximum": 17}},
                    "recommendedAnswer": {"type": "string"},
                    "errata": {"type": ["string", "null"]},
                    "printNoteExtra": {"type": ["string", "null"]},
                    "basis": {"type": "string"},
                    "optionsAnalysis": {"type": "string"},
                    "tip": {"type": ["string", "null"]},
                },
                "required": ["id", "topicId", "principleIds", "recommendedAnswer", "basis", "optionsAnalysis"],
            },
        }
    },
    "required": ["items"],
}

ESSAY_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "title": {"type": "string"},
                    "materials": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "label": {"type": "string"},
                                "text": {"type": "string"},
                            },
                            "required": ["label", "text"],
                        },
                    },
                    "topicIds": {"type": "array", "items": {"type": "integer", "minimum": 1, "maximum": 15}},
                    "principleIds": {"type": "array", "items": {"type": "integer", "minimum": 1, "maximum": 17}},
                    "isRecentHotspot": {"type": "boolean"},
                    "hotspotTag": {"type": ["string", "null"]},
                    "subQuestions": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "label": {"type": "string"},
                                "question": {"type": "string"},
                                "scoreHint": {"type": ["string", "null"]},
                                "principleHint": {"type": "string"},
                                "keyPoints": {"type": "array", "items": {"type": "string"}},
                                "analysis": {"type": "string"},
                            },
                            "required": ["label", "question", "principleHint", "keyPoints", "analysis"],
                        },
                    },
                },
                "required": ["id", "title", "materials", "topicIds", "principleIds", "isRecentHotspot", "subQuestions"],
            },
        }
    },
    "required": ["items"],
}

TOPICS_SCHEMA = {
    "type": "object",
    "properties": {
        "topics": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer", "minimum": 1, "maximum": 15},
                    "code": {"type": "string"},
                    "title": {"type": "string"},
                    "short": {"type": "string"},
                    "summary": {"type": "string"},
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "num": {"type": "string"},
                                "heading": {"type": "string"},
                                "points": {"type": "array", "items": {"type": "string"}},
                            },
                            "required": ["num", "heading", "points"],
                        },
                    },
                },
                "required": ["id", "code", "title", "short", "summary", "items"],
            },
        }
    },
    "required": ["topics"],
}

PRINCIPLES_SCHEMA = {
    "type": "object",
    "properties": {
        "principles": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer", "minimum": 1, "maximum": 17},
                    "title": {"type": "string"},
                    "topicId": {"type": "integer", "minimum": 1, "maximum": 15},
                    "principleText": {"type": "string"},
                    "methodology": {"type": "string"},
                    "examTemplate": {"type": "string"},
                },
                "required": ["id", "title", "topicId", "principleText", "methodology", "examTemplate"],
            },
        }
    },
    "required": ["principles"],
}


def chunk_list(items, size):
    return [items[i : i + size] for i in range(0, len(items), size)]


def validate_mcq_batch(result, batch, q_type):
    if not isinstance(result, dict) or "items" not in result:
        return "Missing items array"
    got = {it["id"]: it for it in result["items"] if isinstance(it, dict) and "id" in it}
    expected_ids = [q["id"] for q in batch]
    missing = [qid for qid in expected_ids if qid not in got]
    if missing:
        return f"Missing IDs: {missing}"
    for q in batch:
        it = got[q["id"]]
        ans = re.sub(r"[^A-D]", "", str(it.get("recommendedAnswer", "")).upper())
        if q_type == "single":
            if len(ans) != 1:
                return f"Bad single recommendedAnswer for {q['id']}: {ans}"
        else:
            ans = "".join(sorted(set(ans)))
            if not (2 <= len(ans) <= 4):
                return f"Bad multi recommendedAnswer for {q['id']}: {ans}"
        it["recommendedAnswer"] = ans
        if ans != q["officialAnswer"] and (not it.get("errata") or len(str(it["errata"]).strip()) < 15):
            return f"Errata text missing/too short for {q['id']} (official={q['officialAnswer']}, rec={ans})"
        if ans == q["officialAnswer"]:
            it["errata"] = None
        if len(str(it.get("basis", "")).strip()) < 12:
            return f"Basis too short for {q['id']}"
        if len(str(it.get("optionsAnalysis", "")).strip()) < 15:
            return f"optionsAnalysis too short for {q['id']}"
    return None


def validate_essay_batch(result, batch):
    if not isinstance(result, dict) or "items" not in result:
        return "Missing items array"
    got = {it["id"]: it for it in result["items"] if isinstance(it, dict) and "id" in it}
    expected_ids = [e["id"] for e in batch]
    missing = [eid for eid in expected_ids if eid not in got]
    if missing:
        return f"Missing essay IDs: {missing}"
    for e in batch:
        it = got[e["id"]]
        if len(str(it.get("title", "")).strip()) < 4:
            return f"Title too short for {e['id']}"
        if not it.get("materials"):
            return f"No materials for {e['id']}"
        if not it.get("subQuestions"):
            return f"No subQuestions for {e['id']}"
        for sq in it["subQuestions"]:
            if len(sq.get("keyPoints", [])) < 2 or len(str(sq.get("analysis", "")).strip()) < 40:
                return f"Thin subQuestion in {e['id']}"
    return None


sem = asyncio.Semaphore(9)


async def run_mcq_batch(q_type: str, b_idx: int, batch: list):
    out_file = ENRICHED / f"{q_type}_{b_idx:02d}.json"
    if out_file.exists():
        cached = json.loads(out_file.read_text(encoding="utf-8"))
        if validate_mcq_batch(cached, batch, q_type) is None:
            log(f"[skip] {out_file.name}")
            return out_file.name

    type_cn = "单项选择题" if q_type == "single" else "多项选择题（至少2项，多选少选不得分）"
    compact_batch = [
        {"id": q["id"], "stem": q["stem"], "options": q["options"], "officialAnswer": q["officialAnswer"]}
        for q in batch
    ]
    base_prompt = f"""你是资深高校《马克思主义基本原理》教研专家。请无需调用任何工具，直接依据《马克思主义基本原理（2023年版）》完成以下 {len(batch)} 道{type_cn}的逐题核校与权威解析，并通过 finish 工具返回严格 JSON。

{ANCHOR_2023}

【核心要求】
1. 必须覆盖全部 {len(batch)} 个题号（一个不漏）。
2. topicId 填最贴合的 1~15 专题编号；principleIds 填关联的 1~17 核心原理编号数组（无直接对应原理则填 []）。
3. 严格核对 officialAnswer（原题库答案）：
   - 绝大多数原题库答案是正确的，此时 recommendedAnswer 必须与 officialAnswer 完全一致，errata 填 null。
   - **仅当**原题库答案明显违背 2023 版统编教材明确定义、史实、数学计算或存在显性错标（例如把正确表述标错、明显漏选必选项、明显误选错误项、计算错误）时，才将 recommendedAnswer 设为教材核对后的正确答案，并在 errata 中用 30~80 字客观说明“原题库标 X，但依据 2023 版教材……应为 Y；如机考直接导入原题库请留意原答案”。切勿吹毛求疵制造假勘误！
   - 若题干/选项存在明显印刷错别字（如“2018年国际金融危机”实为2008年、“辩正”、“认认论”），在 printNoteExtra 简短注明，否则填 null。
4. basis：简明扎实地给出该题对应的 2023 版教材原理/概念/经典著作依据（35~90字，有理有据）。
5. optionsAnalysis：逐项说明正确项为何当选、各干扰项为何错误（80~180字，逻辑清晰，计算题写出完整算式）。
6. tip：一句话考场记忆技巧/易混区分（可填 null）。

待解析题目（共 {len(batch)} 题）：
{json.dumps(compact_batch, ensure_ascii=False)}
"""
    last_err = None
    async with sem:
        for attempt in range(3):
            prompt = base_prompt if not last_err else f"{base_prompt}\n\n【上次校验未通过，请务必修正】：{last_err}"
            try:
                res = await agent(
                    prompt,
                    schema=MCQ_SCHEMA,
                    role=f"解析 {q_type} 批次 {b_idx+1}",
                    model="pro",
                )
                err = validate_mcq_batch(res, batch, q_type)
                if err is None:
                    out_file.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
                    log(f"[ok] {out_file.name} ({len(batch)} items)")
                    return out_file.name
                last_err = err
                log(f"[retry {attempt+1}] {out_file.name}: {err}")
            except Exception as e:
                last_err = str(e)
                log(f"[error {attempt+1}] {out_file.name}: {e}")
    raise RuntimeError(f"Failed {out_file.name} after 3 attempts: {last_err}")


async def run_essay_batch(b_idx: int, batch: list):
    out_file = ENRICHED / f"essays_{b_idx:02d}.json"
    if out_file.exists():
        cached = json.loads(out_file.read_text(encoding="utf-8"))
        if validate_essay_batch(cached, batch) is None:
            log(f"[skip] {out_file.name}")
            return out_file.name

    base_prompt = f"""你是资深高校《马克思主义基本原理》教研专家。请无需调用任何工具，直接将以下 {len(batch)} 道材料分析题整理为结构化题面并依据《马克思主义基本原理（2023年版）》撰写高分标准参考答案，通过 finish 工具返回严格 JSON。

{ANCHOR_2023}

【核心要求】
1. 必须完整覆盖全部 {len(batch)} 道题（id 严格对应）。
2. title：提炼 8~20 字的简洁主题标题（便于复习检索，如“新质生产力与社会基本矛盾”）。
3. materials：忠实保留原题全部材料内容（将 PDF 硬换行整理为自然段，严禁删减或概括替代原文！若只有一段未标号材料，label 填“材料”；若有多则材料，label 按“材料 1”“材料 2”等标注）。
4. subQuestions：忠实保留原题每一个小问（label 如“（1）”“（2）”，若有分值如“（10 分）”提取到 scoreHint，否则 null）。每个小问必须给出：
   - principleHint：1 句话点明考察的核心原理与答题切入角度（供前端“先看提示”按钮使用）。
   - keyPoints：3~5 条清晰简练的得分要点数组（每条 20~55 字，用“核心概念+阐释”格式，便于考前速背与模拟考踩点自评）。
   - analysis：紧扣本题材料原文展开的完整规范作答段落（120~260 字，做到“原理+结合材料具体事例/引文+方法论/现实意义”三段式闭环）。
5. topicIds：关联专题编号数组（1~15）；principleIds：关联核心原理编号数组（1~17）。
6. isRecentHotspot：对于紧扣 2022–2026 近期重大时政热点与高频大题方向（如党的二十大、中国式现代化、“两个结合”、新质生产力、人工智能/DeepSeek/科技伦理、二十届三中/四中全会、“十五五”规划建议、中华民族共同体、“两个毫不动摇”、党纪学习教育等，尤其是 E78–E106）设为 true 并给出 4~10 字的 hotspotTag（如“十五五规划建议”“人工智能发展与监管”），其余设为 false 且 hotspotTag 为 null。

待整理与作答的材料分析题（共 {len(batch)} 题）：
{json.dumps(batch, ensure_ascii=False)}
"""
    last_err = None
    async with sem:
        for attempt in range(3):
            prompt = base_prompt if not last_err else f"{base_prompt}\n\n【上次校验未通过，请务必修正】：{last_err}"
            try:
                res = await agent(
                    prompt,
                    schema=ESSAY_SCHEMA,
                    role=f"材料分析题 批次 {b_idx+1}",
                    model="pro",
                )
                err = validate_essay_batch(res, batch)
                if err is None:
                    out_file.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
                    log(f"[ok] {out_file.name} ({len(batch)} essays)")
                    return out_file.name
                last_err = err
                log(f"[retry {attempt+1}] {out_file.name}: {err}")
            except Exception as e:
                last_err = str(e)
                log(f"[error {attempt+1}] {out_file.name}: {e}")
    raise RuntimeError(f"Failed {out_file.name} after 3 attempts: {last_err}")


async def run_topics_batch(b_idx: int, topics_slice: list):
    out_file = ENRICHED / f"topics_{b_idx:02d}.json"
    if out_file.exists():
        log(f"[skip] {out_file.name}")
        return out_file.name

    base_prompt = f"""你是资深高校《马克思主义基本原理》教研专家。请无需调用任何工具，严格对照老师下发的复习提纲与《马克思主义基本原理（2023年版）》统编教材，为以下 {len(topics_slice)} 个专题补全详实、准确、可直接背诵的复习知识点精讲，通过 finish 工具返回严格 JSON。

{ANCHOR_2023}

【核心要求】
1. 必须覆盖本批次所有专题及提纲中列出的每一条编号考点（一级条目 num 为 "1","2"...，下属小问合并展开到该条目的 points 数组中，一条不漏！）。
2. short：给每个专题提炼 4~8 字短标题（用于前端筛选胶囊标签，如“辩证唯物论”“劳动价值论”）。
3. summary：用 1~2 句话精炼串起本专题的核心逻辑主线（35~80 字）。
4. points：每一条要点都必须是完整、精准、有理有据的教材标准表述，并**用双花括号 `{{{{关键词}}}}` 标记每条中最核心的 2~4 个考场采分关键词**（供前端「挖空背诵模式」遮挡自测，严禁嵌套花括号，例如：“世界的真正统一性在于它的{{{{物质性}}}}，方法论要求坚持{{{{一切从实际出发、实事求是}}}}。”）。每个专题至少包含 15 处 `{{{{...}}}}` 挖空点。
5. 凡老师提纲中提出的具体设问（如“这个‘最大国情’是什么”、“有哪几个？其中哪一个是根本规律”、“为什么？”、“‘两个必然’内容是什么，出自哪部著作”等），必须在 points 中直接、明确、准确地给出完整答案！

待补全的专题原始提纲：
{json.dumps(topics_slice, ensure_ascii=False)}
"""
    async with sem:
        for attempt in range(3):
            try:
                res = await agent(
                    base_prompt,
                    schema=TOPICS_SCHEMA,
                    role=f"专题精讲 批次 {b_idx+1}",
                    model="pro",
                )
                if len(res.get("topics", [])) == len(topics_slice):
                    out_file.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
                    log(f"[ok] {out_file.name}")
                    return out_file.name
            except Exception as e:
                log(f"[error {attempt+1}] {out_file.name}: {e}")
    raise RuntimeError(f"Failed {out_file.name}")


async def run_principles_batch():
    out_file = ENRICHED / "principles_all.json"
    if out_file.exists():
        log(f"[skip] {out_file.name}")
        return out_file.name

    base_prompt = f"""你是资深高校《马克思主义基本原理》教研专家。请无需调用任何工具，依据《马克思主义基本原理（2023年版）》为老师汇总的全部 17 条马基主要“原理”编写考场高分背诵卡片，通过 finish 工具返回严格 JSON。

{ANCHOR_2023}

【核心要求】
1. 必须覆盖全部 17 条原理（id 严格为 1~17，title 保持老师原提纲表述）。
2. topicId：填入该原理最主要归属的专题编号（1~15）。
3. principleText：准确、完整的 2023 版教材原理核心内容（80~180 字），用 `{{{{关键词}}}}` 标记 3~6 个核心采分词。
4. methodology：对应的方法论要求与现实指导意义（50~120 字），用 `{{{{关键词}}}}` 标记 2~4 个关键词。
5. examTemplate：给出清晰的【材料分析题万能答题模板】（80~160 字，告诉考生在考场上遇到此类材料题如何分步“亮原理→析材料→落方法论”拿高分）。

全部 17 条主要原理列表：
{json.dumps(RAW_SYLLABUS["principles"], ensure_ascii=False)}
"""
    async with sem:
        for attempt in range(3):
            try:
                res = await agent(
                    base_prompt,
                    schema=PRINCIPLES_SCHEMA,
                    role="17条核心原理万能背诵卡",
                    model="pro",
                )
                if len(res.get("principles", [])) == 17:
                    out_file.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
                    log(f"[ok] {out_file.name}")
                    return out_file.name
            except Exception as e:
                log(f"[error {attempt+1}] {out_file.name}: {e}")
    raise RuntimeError("Failed principles_all.json")


phase("Phase 1: Enrich Knowledge Base (15 Topics + 17 Principles)")
topic_chunks = chunk_list(RAW_SYLLABUS["topics"], 5)
kb_res = await asyncio.gather(*([run_topics_batch(i, ch) for i, ch in enumerate(topic_chunks)] + [run_principles_batch()]))
log(f"Phase 1 done: {len(kb_res)} batches")

phase("Phase 2: Enrich 361 Single-Choice Questions")
single_chunks = chunk_list(RAW_SINGLE, 21)
single_res = await asyncio.gather(*[run_mcq_batch("single", i, ch) for i, ch in enumerate(single_chunks)])
log(f"Phase 2 done: {len(single_res)} batches")

phase("Phase 3: Enrich 351 Multi-Choice Questions")
multi_chunks = chunk_list(RAW_MULTI, 20)
multi_res = await asyncio.gather(*[run_mcq_batch("multi", i, ch) for i, ch in enumerate(multi_chunks)])
log(f"Phase 3 done: {len(multi_res)} batches")

phase("Phase 4: Enrich 106 Material Analysis Essays")
essay_chunks = chunk_list(RAW_ESSAYS, 6)
essay_res = await asyncio.gather(*[run_essay_batch(i, ch) for i, ch in enumerate(essay_chunks)])
log(f"Phase 4 done: {len(essay_res)} batches")

total_done = len(kb_res) + len(single_res) + len(multi_res) + len(essay_res)
log(f"ALL DONE! Completed {total_done} batches.")
print(f"COMPLETED_BATCHES={total_done}")
