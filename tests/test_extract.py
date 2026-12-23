import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import extract_pdfs  # noqa: E402

SYLLABUS_PDF = Path(
    "C:/Users/sinzhilin/.gemini/antigravity/brain/1c1e9f5e-cdd5-4629-87a9-eed7667e4fce/.user_uploaded/media_1797995317746_ab26ca6c.pdf"
)
BANK_PDF = Path(
    "C:/Users/sinzhilin/.gemini/antigravity/brain/1c1e9f5e-cdd5-4629-87a9-eed7667e4fce/.user_uploaded/media_1797995352190_368b4a91.pdf"
)


def test_extract_single_choice_count_and_anomalies():
    data = extract_pdfs.extract_question_bank(BANK_PDF)
    singles = data["single"]
    assert len(singles) == 361
    assert [q["num"] for q in singles] == list(range(1, 362))
    for q in singles:
        assert q["stem"].strip(), f"Empty stem in S{q['num']}"
        assert set(q["options"].keys()) == {"A", "B", "C", "D"}, f"Bad options in S{q['num']}: {q['options']}"
        for k, v in q["options"].items():
            assert v.strip(), f"Empty option {k} in S{q['num']}"
        assert q["officialAnswer"] in {"A", "B", "C", "D"}, f"Bad answer in S{q['num']}: {q['officialAnswer']}"

    # Specific PDF print anomalies fixed cleanly
    s3 = singles[2]
    assert "主体和客体的关系问题" in s3["options"]["D"]
    assert s3["printNote"] is not None
    s22 = singles[21]
    assert "是否承认社会意识的能动作用" in s22["options"]["D"]
    assert s22["printNote"] is not None

    # Answer offset 345-350 -> 346-350 mapped accurately
    assert singles[344]["officialAnswer"] == "D"  # S345 古代朴素唯物主义 -> D
    assert singles[345]["officialAnswer"] == "D"  # S346 虚拟实践 -> D
    assert singles[346]["officialAnswer"] == "C"  # S347 量变质变规律 -> C
    assert singles[347]["officialAnswer"] == "B"  # S348 相对性 -> B
    assert singles[348]["officialAnswer"] == "D"  # S349 物质生产方式 -> D
    assert singles[349]["officialAnswer"] == "D"  # S350 生产剩余价值 -> D
    assert singles[360]["officialAnswer"] == "C"  # S361 满足全体社会成员的需要 -> C


def test_extract_multi_choice_count_and_fields():
    data = extract_pdfs.extract_question_bank(BANK_PDF)
    multis = data["multi"]
    assert len(multis) == 351
    assert [q["num"] for q in multis] == list(range(1, 352))
    for q in multis:
        assert q["stem"].strip(), f"Empty stem in M{q['num']}"
        assert set(q["options"].keys()) == {"A", "B", "C", "D"}, f"Bad options in M{q['num']}: {q['options']}"
        for k, v in q["options"].items():
            assert v.strip(), f"Empty option {k} in M{q['num']}"
        ans = q["officialAnswer"]
        assert 2 <= len(ans) <= 4 and set(ans).issubset({"A", "B", "C", "D"}), f"Bad ans M{q['num']}: {ans}"
        assert ans == "".join(sorted(ans)), f"Unsorted ans M{q['num']}: {ans}"

    assert multis[0]["officialAnswer"] == "ABCD"
    assert multis[350]["officialAnswer"] == "BCD"


def test_extract_essays_count_and_nonempty():
    data = extract_pdfs.extract_question_bank(BANK_PDF)
    essays = data["essays"]
    assert len(essays) == 106
    assert [e["num"] for e in essays] == list(range(1, 107))
    for e in essays:
        assert e["rawText"].strip(), f"Empty essay E{e['num']}"
        assert len(e["rawText"]) >= 40, f"Too short essay E{e['num']}: {e['rawText']}"


def test_extract_syllabus_topics_and_principles():
    syl = extract_pdfs.extract_syllabus(SYLLABUS_PDF)
    assert len(syl["topics"]) == 15
    assert [t["id"] for t in syl["topics"]] == list(range(1, 16))
    assert len(syl["principles"]) == 17
    assert [p["id"] for p in syl["principles"]] == list(range(1, 18))


def test_conservative_dedup_groups_exact_duplicates_only():
    data = extract_pdfs.extract_question_bank(BANK_PDF)
    singles = extract_pdfs.mark_conservative_duplicates(data["single"])
    by_num = {q["num"]: q for q in singles}
    # S7 & S73: “有用即真理” vs “有用就是真理” with identical 4 options -> same duplicateGroup
    assert by_num[7]["duplicateGroup"] is not None
    assert by_num[7]["duplicateGroup"] == by_num[73]["duplicateGroup"]
    # S28 & S52: identical stem + same 4 options (different order) -> same duplicateGroup
    assert by_num[28]["duplicateGroup"] is not None
    assert by_num[28]["duplicateGroup"] == by_num[52]["duplicateGroup"]
    # S7 & S159 have completely different options (实用主义 vs 绝对性/相对性/客观性/全面性) -> NOT merged!
    assert by_num[7]["duplicateGroup"] != by_num[159]["duplicateGroup"]
    # S241 (谈虎色变) vs S358 (画饼充饥): different idioms -> NOT merged!
    assert by_num[241]["duplicateGroup"] is None or by_num[241]["duplicateGroup"] != by_num[358]["duplicateGroup"]

    multis = extract_pdfs.mark_conservative_duplicates(data["multi"])
    m_by_num = {q["num"]: q for q in multis}
    assert m_by_num[212]["duplicateGroup"] is not None
    assert m_by_num[212]["duplicateGroup"] == m_by_num[286]["duplicateGroup"]
    assert m_by_num[152]["duplicateGroup"] == m_by_num[322]["duplicateGroup"]
