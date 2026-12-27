"""Lossless PDF extractor & conservative deduplicator for Marxism review materials."""

from __future__ import annotations

import json
import re
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import pymupdf

FULLWIDTH_MAP = str.maketrans("ＡＢＣＤ．、：", "ABCD.、:")


def _read_pdf_pages(pdf_path: Path) -> list[str]:
    doc = pymupdf.open(str(pdf_path))
    pages: list[str] = []
    for idx, page in enumerate(doc):
        text = page.get_text("text")
        lines = text.splitlines()
        cleaned: list[str] = []
        page_num_str = str(idx + 1)
        for i, line in enumerate(lines):
            stripped = line.strip()
            # Strip standalone page number header/footer matching the PDF page index
            if stripped == page_num_str and (i <= 2 or i >= len(lines) - 3):
                continue
            cleaned.append(line.rstrip())
        pages.append("\n".join(cleaned))
    doc.close()
    return pages


def _split_sequential_blocks(text: str, total: int, allow_bare_num: bool = False) -> list[tuple[int, str]]:
    """Split text into numbered blocks 1..total sequentially, avoiding false splits on years."""
    lines = text.splitlines()
    starts: list[tuple[int, int, str]] = []  # (line_idx, q_num, rest_of_line)
    expected = 1

    for idx, line in enumerate(lines):
        if expected > total:
            break
        # Match expected question number at start of line
        m = re.match(rf"^\s*{expected}\s*[、\.．]\s*(.*)$", line)
        if not m and allow_bare_num:
            m = re.match(rf"^\s*{expected}\s*$", line)
            if m:
                starts.append((idx, expected, ""))
                expected += 1
                continue
        if m:
            rest = m.group(1)
            # Guard against lines like "19 世纪..." matching 19 (already guarded by delimiter, double check)
            starts.append((idx, expected, rest))
            expected += 1

    if len(starts) != total:
        missing = expected
        raise ValueError(f"Expected {total} sequential items, found {len(starts)} (stuck at #{missing})")

    blocks: list[tuple[int, str]] = []
    for i, (line_idx, num, rest) in enumerate(starts):
        end_idx = starts[i + 1][0] if i + 1 < len(starts) else len(lines)
        body_lines = [rest] + lines[line_idx + 1 : end_idx]
        block = "\n".join(body_lines).strip()
        blocks.append((num, block))
    return blocks


def _clean_inline_breaks(text: str) -> str:
    """Join PDF soft line wraps inside Chinese prose while preserving English word spaces."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return ""
    out = lines[0]
    for nxt in lines[1:]:
        # If previous ends with ASCII letter/digit and next starts with ASCII letter/digit, keep a space
        if re.search(r"[A-Za-z0-9]$", out) and re.match(r"^[A-Za-z0-9]", nxt):
            out += " " + nxt
        else:
            out += nxt
    out = re.sub(r"[ \t]{2,}", " ", out)
    return out.strip()


def _parse_mcq_block(num: int, block: str, q_type: str) -> dict[str, Any]:
    """Parse stem and A/B/C/D options from one MCQ text block."""
    norm_block = block.translate(FULLWIDTH_MAP)
    print_notes: list[str] = []

    # Find option markers A, B, C, D in order.
    # Handle cases with punctuation (A. / A． / A、) OR missing punctuation before Chinese char (e.g., "C 物质性", "B 地理条件", "A 任何")
    opt_pattern = re.compile(
        r"(?:(?<=^)|(?<=\s)|(?<=[\u4e00-\u9fff）\)。；：？！]))([A-D])(?:\s*[\.、．]\s*|\s+(?=[\u4e00-\u9fff“\"《（\(0-9]))",
        re.MULTILINE,
    )

    matches = list(opt_pattern.finditer(norm_block))

    # Filter matches to locate the true A -> B -> C -> D sequence (handling duplicate C typo like S3, S22)
    selected: list[tuple[str, re.Match[str]]] = []
    target_order = ["A", "B", "C", "D"]

    # Search from the earliest plausible 'A' that yields 4 options
    a_indices = [i for i, m in enumerate(matches) if m.group(1) == "A"]
    chosen_seq: list[tuple[str, re.Match[str]]] | None = None

    for a_idx in a_indices:
        seq: list[tuple[str, re.Match[str]]] = [("A", matches[a_idx])]
        cursor = a_idx + 1
        # Expect B, C, D (or B, C, C if PDF typoed D as C)
        for want in ["B", "C", "D"]:
            found = None
            for j in range(cursor, len(matches)):
                lbl = matches[j].group(1)
                if lbl == want:
                    found = (want, matches[j])
                    cursor = j + 1
                    break
                if want == "D" and lbl == "C":
                    found = ("D", matches[j])
                    cursor = j + 1
                    break
            if found is None:
                break
            seq.append(found)
        if len(seq) == 4:
            # Verify the stem before A isn't empty and contains question text
            if norm_block[: seq[0][1].start()].strip():
                chosen_seq = seq
                break

    if chosen_seq is None:
        raise ValueError(f"Could not parse 4 options for {q_type}#{num}:\n{norm_block}")

    if chosen_seq[3][1].group(1) == "C":
        print_notes.append("原题库排版瑕疵：选项 D 原文误印为 C，已规范为 D。")

    stem_raw = norm_block[: chosen_seq[0][1].start()]
    stem = _clean_inline_breaks(stem_raw)

    options: dict[str, str] = {}
    for idx, (label, m) in enumerate(chosen_seq):
        val_start = m.end()
        val_end = chosen_seq[idx + 1][1].start() if idx + 1 < 4 else len(norm_block)
        val = _clean_inline_breaks(norm_block[val_start:val_end])
        options[label] = val

    return {
        "id": f"{'S' if q_type == 'single' else 'M'}{num}",
        "num": num,
        "type": q_type,
        "stem": stem,
        "options": options,
        "printNote": " ".join(print_notes) if print_notes else None,
    }


def _parse_single_answers(ans_text: str) -> tuple[dict[int, str], dict[int, str]]:
    """Parse single-choice answers (supports Spring 361 & Fall 379), returning (answers_by_num, notes_by_num)."""
    answers: dict[int, str] = {}
    notes: dict[int, str] = {}
    cursor = 1
    for m in re.finditer(r"(\d+)(?:-(\d+))?\s*[\.．]\s*([A-D]+)", ans_text):
        start = int(m.group(1))
        end = int(m.group(2)) if m.group(2) else start
        letters = m.group(3)
        if start == 345 and end == 350 and len(letters) == 5 and cursor == 346:
            # Known PDF answer-key label typo: "345-350. DCBDD" right after "341-345. CDBBD"
            start = 346
            for n in range(346, 351):
                notes[n] = "原题库答案页将 346-350 题组号误印为 345-350（共 5 个字母 DCBDD），已按顺序校对归位。"
        elif start == 375 and end == 379 and len(letters) == 4 and cursor == 376:
            # Known Fall 2026 PDF answer-key label typo: "375-379. ADCA" right after "371-375. BDCDA"
            start = 376
            for n in range(376, 380):
                notes[n] = "原题库答案页将 376-379 题组号误印为 375-379（共 4 个字母 ADCA），已按顺序校对归位。"
        expected_len = end - start + 1
        if len(letters) != expected_len:
            raise ValueError(f"Single answer mismatch at {m.group(0)}: expected {expected_len}, got {len(letters)}")
        for offset, ch in enumerate(letters):
            answers[start + offset] = ch
        cursor = end + 1

    if not answers or sorted(answers.keys()) != list(range(1, max(answers) + 1)):
        raise ValueError(f"Non-contiguous single answers: count={len(answers)}")
    return answers, notes


def _parse_multi_answers(ans_text: str) -> dict[int, str]:
    """Parse multi-choice answers (supports Spring 351 & Fall 367)."""
    answers: dict[int, str] = {}
    for line in ans_text.splitlines():
        line = line.strip()
        if not line:
            continue
        m = re.match(r"^(\d+)(?:-(\d+))?\s*[\.．]\s*(.+)$", line)
        if not m:
            continue
        start = int(m.group(1))
        end = int(m.group(2)) if m.group(2) else start
        tokens = re.findall(r"[A-D]{2,4}", m.group(3))
        expected_len = end - start + 1
        if len(tokens) != expected_len:
            raise ValueError(f"Multi answer mismatch on line '{line}': expected {expected_len}, got {len(tokens)}")
        for offset, tok in enumerate(tokens):
            answers[start + offset] = "".join(sorted(tok))

    if not answers or sorted(answers.keys()) != list(range(1, max(answers) + 1)):
        raise ValueError(f"Non-contiguous multi answers: count={len(answers)}")
    return answers


def _clean_essay_text(raw: str) -> str:
    lines = [ln.rstrip() for ln in raw.splitlines()]
    # Collapse excessive blank lines while preserving material/question paragraph boundaries
    out: list[str] = []
    for ln in lines:
        s = ln.strip()
        if not s:
            if out and out[-1] != "":
                out.append("")
        else:
            out.append(s)
    return "\n".join(out).strip()


def extract_question_bank(pdf_path: Path) -> dict[str, Any]:
    pages = _read_pdf_pages(pdf_path)
    full = "\n".join(pages)

    s1_idx = full.index("一、单项选择题")
    s2_idx = full.index("二、多项选择题")
    s3_idx = full.index("三、材料分析题")
    ans_idx = full.index("参考答案")

    sec1_text = full[s1_idx:s2_idx]
    sec2_text = full[s2_idx:s3_idx]
    sec3_text = full[s3_idx:ans_idx]
    ans_text = full[ans_idx:]

    # Trim section headers
    sec1_body = sec1_text[sec1_text.index("要求的。）") + len("要求的。）") :]
    sec2_body = sec2_text[sec2_text.index("分。）") + len("分。）") :]
    sec3_body = sec3_text[sec3_text.index("问题。）") + len("问题。）") :]

    a1_text = ans_text[ans_text.index("一、单选题") : ans_text.index("二、多选题")]
    a2_text = ans_text[ans_text.index("二、多选题") : ans_text.index("三、材料分析题")]

    single_ans, single_ans_notes = _parse_single_answers(a1_text)
    multi_ans = _parse_multi_answers(a2_text)

    single_blocks = _split_sequential_blocks(sec1_body, len(single_ans))
    singles = []
    for num, blk in single_blocks:
        q = _parse_mcq_block(num, blk, "single")
        q["officialAnswer"] = single_ans[num]
        if num in single_ans_notes:
            q["printNote"] = (
                f"{q['printNote']} {single_ans_notes[num]}" if q["printNote"] else single_ans_notes[num]
            )
        singles.append(q)

    multi_blocks = _split_sequential_blocks(sec2_body, len(multi_ans))
    multis = []
    for num, blk in multi_blocks:
        q = _parse_mcq_block(num, blk, "multi")
        q["officialAnswer"] = multi_ans[num]
        multis.append(q)

    # Detect sequential essay count automatically (106 in Spring 2026, 110 in Fall 2026)
    essay_blocks = None
    for guess in range(140, 80, -1):
        try:
            essay_blocks = _split_sequential_blocks(sec3_body, guess, allow_bare_num=True)
            break
        except ValueError:
            continue
    if essay_blocks is None:
        raise ValueError("Could not detect sequential essay blocks")
    essays = []
    for num, blk in essay_blocks:
        essays.append({
            "id": f"E{num}",
            "num": num,
            "rawText": _clean_essay_text(blk),
        })

    return {
        "single": singles,
        "multi": multis,
        "essays": essays,
    }


def _rev_key_mcq(q: dict[str, Any]) -> tuple[str, tuple[str, ...]]:
    norm = lambda s: re.sub(r"\s+", "", s.translate(FULLWIDTH_MAP))
    return (norm(q["stem"]), tuple(norm(q["options"][c]) for c in "ABCD"))


def _rev_key_essay(e: dict[str, Any]) -> str:
    return re.sub(r"\s+", "", e["rawText"].translate(FULLWIDTH_MAP))


def tag_semester_revisions(spring_bank: dict[str, Any], fall_bank: dict[str, Any]) -> dict[str, Any]:
    """Compare Spring 2026 and Fall 2026 banks without deleting removed questions.

    Marks every question with:
    - revision: 'common' | 'added' | 'removed'
    - inFall2026: True for common/added, False for removed
    """
    out: dict[str, Any] = {}
    for sec in ("single", "multi"):
        spring_items = spring_bank[sec]
        fall_items = fall_bank[sec]
        spring_keys = {_rev_key_mcq(q) for q in spring_items}
        fall_keys = {_rev_key_mcq(q) for q in fall_items}

        combined = []
        for q in fall_items:
            item = dict(q)
            is_new = _rev_key_mcq(q) not in spring_keys
            item["revision"] = "added" if is_new else "common"
            item["inFall2026"] = True
            combined.append(item)

        # Keep any deleted Spring questions at the end with revision='removed' (never delete)
        for q in spring_items:
            if _rev_key_mcq(q) not in fall_keys:
                item = dict(q)
                item["revision"] = "removed"
                item["inFall2026"] = False
                combined.append(item)
        out[sec] = combined

    spring_e_keys = {_rev_key_essay(e) for e in spring_bank["essays"]}
    fall_e_keys = {_rev_key_essay(e) for e in fall_bank["essays"]}
    combined_e = []
    for e in fall_bank["essays"]:
        item = dict(e)
        item["revision"] = "added" if _rev_key_essay(e) not in spring_e_keys else "common"
        item["inFall2026"] = True
        combined_e.append(item)
    for e in spring_bank["essays"]:
        if _rev_key_essay(e) not in fall_e_keys:
            item = dict(e)
            item["revision"] = "removed"
            item["inFall2026"] = False
            combined_e.append(item)
    out["essays"] = combined_e
    return out


def _normalize_for_dedup(text: str) -> str:
    s = text.translate(FULLWIDTH_MAP).lower()
    # Normalize minor typos/equivalents that only differ superficially
    s = s.replace("就是", "即").replace("辨正", "辩证").replace("辩正", "辩证").replace("辨证", "辩证")
    s = s.replace("惟一", "唯一").replace("认认论", "认识论").replace("产生条件", "生产条件")
    s = re.sub(r"[\s\(\)（）【】\[\]「」『』“”\"'‘’、。，,；;：:？\?！!·•\-—…\.]", "", s)
    return s


def _sim(a: str, b: str) -> float:
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def mark_conservative_duplicates(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Conservatively group ONLY genuinely duplicate MCQs (same stem AND same 4 option set)."""
    n = len(questions)
    norm_stems = [_normalize_for_dedup(q["stem"]) for q in questions]
    norm_opt_sets = [sorted(_normalize_for_dedup(v) for v in q["options"].values()) for q in questions]

    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    for i in range(n):
        for j in range(i + 1, n):
            stem_sim = _sim(norm_stems[i], norm_stems[j])
            if stem_sim < 0.74:
                continue
            # Ensure correct answer options match pairwise (same count, each >= 0.84)
            ans_i = [_normalize_for_dedup(questions[i]["options"][c]) for c in questions[i]["officialAnswer"]]
            ans_j = [_normalize_for_dedup(questions[j]["options"][c]) for c in questions[j]["officialAnswer"]]
            if len(ans_i) != len(ans_j):
                continue
            rem_aj = list(ans_j)
            ans_scores = []
            for ai in ans_i:
                best_k = max(range(len(rem_aj)), key=lambda k: _sim(ai, rem_aj[k]))
                ans_scores.append(_sim(ai, rem_aj.pop(best_k)))
            if min(ans_scores) < 0.84:
                continue
            # Compare all 4 options pairwise via optimal greedy matching
            opts_i = norm_opt_sets[i]
            opts_j = list(norm_opt_sets[j])
            scores = []
            for oi in opts_i:
                best_k = max(range(len(opts_j)), key=lambda k: _sim(oi, opts_j[k]))
                scores.append(_sim(oi, opts_j.pop(best_k)))
            scores_sorted = sorted(scores)
            avg_opt_sim = sum(scores) / 4.0
            # Rule 1: High stem sim + all 4 options substantially identical
            # Rule 2: 100% identical options + high stem sim (>=0.75) unless quoting different idioms/names
            quotes_i = {_normalize_for_dedup(x) for x in re.findall(r"“([^”]+)”", questions[i]["stem"])}
            quotes_j = {_normalize_for_dedup(x) for x in re.findall(r"“([^”]+)”", questions[j]["stem"])}
            different_quotes = bool(quotes_i and quotes_j and quotes_i != quotes_j and _sim("".join(sorted(quotes_i)), "".join(sorted(quotes_j))) < 0.80)
            if different_quotes:
                continue
            if (stem_sim >= 0.85 and avg_opt_sim >= 0.88 and scores_sorted[1] >= 0.85 and scores_sorted[0] >= 0.60) or (
                stem_sim >= 0.74 and scores_sorted[0] >= 0.95
            ):
                union(i, j)

    groups: dict[int, list[int]] = {}
    for idx in range(n):
        groups.setdefault(find(idx), []).append(idx)

    result = [dict(q) for q in questions]
    group_counter = 1
    prefix = questions[0]["type"][0].upper() if questions else "Q"

    for root, members in sorted(groups.items(), key=lambda kv: kv[1][0]):
        if len(members) == 1:
            q = result[members[0]]
            q["duplicateGroup"] = None
            q["isPrimary"] = True
            q["duplicatePeers"] = []
        else:
            gid = f"DUP-{prefix}{group_counter:03d}"
            group_counter += 1
            # Choose primary: prefer one without printNote and cleanest/longest stem
            primary_idx = min(
                members,
                key=lambda m: (1 if result[m].get("printNote") else 0, -len(result[m]["stem"]), result[m]["num"]),
            )
            peer_ids = [result[m]["id"] for m in members]
            for m in members:
                q = result[m]
                q["duplicateGroup"] = gid
                q["isPrimary"] = m == primary_idx
                q["duplicatePeers"] = [pid for pid in peer_ids if pid != q["id"]]

    return result


def extract_syllabus(pdf_path: Path) -> dict[str, Any]:
    pages = _read_pdf_pages(pdf_path)
    full = "\n".join(pages)

    princ_idx = full.index("马基主要“原理”汇总")
    topics_raw = full[:princ_idx]
    princ_raw = full[princ_idx:]

    # Parse 15 topics
    topic_matches = list(re.finditer(r"(?m)^\s*(专题[一二三四五六七八九十]+)\s+(.+)$", topics_raw))
    if len(topic_matches) != 15:
        raise ValueError(f"Expected 15 topics, found {len(topic_matches)}")

    topics = []
    for idx, m in enumerate(topic_matches):
        code = m.group(1).strip()
        title = m.group(2).strip()
        start = m.end()
        end = topic_matches[idx + 1].start() if idx + 1 < len(topic_matches) else len(topics_raw)
        outline_text = topics_raw[start:end].strip()
        topics.append({
            "id": idx + 1,
            "code": code,
            "title": title,
            "rawOutline": outline_text,
        })

    # Parse 17 principles
    princ_lines = princ_raw[len("马基主要“原理”汇总") :].strip()
    princ_blocks = _split_sequential_blocks(princ_lines, 17)
    principles = []
    for num, blk in princ_blocks:
        principles.append({
            "id": num,
            "title": _clean_inline_breaks(blk),
        })

    return {
        "topics": topics,
        "principles": principles,
    }


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    build_dir = root / "build"
    build_dir.mkdir(exist_ok=True)

    syllabus_pdf = Path(
        "C:/Users/sinzhilin/.gemini/antigravity/brain/1c1e9f5e-cdd5-4629-87a9-eed7667e4fce/.user_uploaded/media_1797995317746_ab26ca6c.pdf"
    )
    spring_bank_pdf = Path(
        "C:/Users/sinzhilin/.gemini/antigravity/brain/1c1e9f5e-cdd5-4629-87a9-eed7667e4fce/.user_uploaded/media_1797995352190_368b4a91.pdf"
    )
    fall_bank_pdf = Path(
        "C:/Users/sinzhilin/.gemini/antigravity/brain/1c1e9f5e-cdd5-4629-87a9-eed7667e4fce/.user_uploaded/media_1798370406634_4d1c920f.pdf"
    )

    spring_bank = extract_question_bank(spring_bank_pdf)
    fall_bank = extract_question_bank(fall_bank_pdf)
    bank = tag_semester_revisions(spring_bank, fall_bank)
    bank["single"] = mark_conservative_duplicates(bank["single"])
    bank["multi"] = mark_conservative_duplicates(bank["multi"])
    syl = extract_syllabus(syllabus_pdf)

    (build_dir / "raw_single.json").write_text(json.dumps(bank["single"], ensure_ascii=False, indent=2), encoding="utf-8")
    (build_dir / "raw_multi.json").write_text(json.dumps(bank["multi"], ensure_ascii=False, indent=2), encoding="utf-8")
    (build_dir / "raw_essays.json").write_text(json.dumps(bank["essays"], ensure_ascii=False, indent=2), encoding="utf-8")
    (build_dir / "raw_syllabus.json").write_text(json.dumps(syl, ensure_ascii=False, indent=2), encoding="utf-8")

    s_unique = sum(1 for q in bank["single"] if q["isPrimary"])
    m_unique = sum(1 for q in bank["multi"] if q["isPrimary"])
    print(f"Extracted: Single={len(bank['single'])} (unique={s_unique}), Multi={len(bank['multi'])} (unique={m_unique}), Essays={len(bank['essays'])}, Topics={len(syl['topics'])}, Principles={len(syl['principles'])}")


if __name__ == "__main__":
    main()
