"""Strict end-to-end data integrity gate for all 856 questions (Fall 2026 revised), 15 topics, and 17 principles."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def _load(name: str):
    path = DATA / name
    assert path.exists(), f"Missing data file: {path}"
    return json.loads(path.read_text(encoding="utf-8"))


def test_meta_counts_and_catalog():
    meta = _load("meta.json")
    assert "szl" not in json.dumps(meta, ensure_ascii=False).lower()
    assert len(meta["topics"]) == 15
    assert [t["id"] for t in meta["topics"]] == list(range(1, 16))
    assert len(meta["principles"]) == 17
    assert [p["id"] for p in meta["principles"]] == list(range(1, 18))
    c = meta["counts"]
    assert c["single"] == 379
    assert c["multi"] == 367
    assert c["essays"] == 110
    assert c["topics"] == 15
    assert c["principles"] == 17
    assert c["fallAddedSingle"] == 18
    assert c["fallAddedMulti"] == 16
    assert c["fallAddedEssays"] == 4
    assert c["fallRemovedSingle"] == 0
    assert c["fallRemovedMulti"] == 0
    assert c["fallRemovedEssays"] == 0
    assert c["errataSingle"] == 5
    assert c["errataMulti"] == 1
    assert 350 <= c["singleUnique"] <= 379
    assert 340 <= c["multiUnique"] <= 367


def test_single_choice_completeness_and_explanations():
    singles = _load("single.json")
    assert len(singles) == 379
    assert [q["num"] for q in singles] == list(range(1, 380))
    added = 0
    for q in singles:
        assert q["id"] == f"S{q['num']}"
        assert q["type"] == "single"
        assert q["revision"] in {"common", "added", "removed"}
        assert isinstance(q["inFall2026"], bool)
        if q["revision"] == "added":
            added += 1
        assert len(q["stem"].strip()) >= 5
        assert set(q["options"].keys()) == {"A", "B", "C", "D"}
        assert q["officialAnswer"] in {"A", "B", "C", "D"}
        assert q["recommendedAnswer"] in {"A", "B", "C", "D"}
        if q["recommendedAnswer"] != q["officialAnswer"]:
            assert q.get("errata") and len(q["errata"].strip()) >= 15, f"Missing errata explanation on {q['id']}"
        assert 1 <= q["topicId"] <= 15
        assert isinstance(q["principleIds"], list)
        assert all(1 <= pid <= 17 for pid in q["principleIds"])
        exp = q["explanation"]
        assert len(exp["basis"].strip()) >= 12, f"Thin basis on {q['id']}"
        assert len(exp["options"].strip()) >= 15, f"Thin options analysis on {q['id']}"
    assert added == 18
    # Verify Fall 2026 newly detected errata on S369 (official B vs textbook C)
    s369 = singles[368]
    assert s369["officialAnswer"] == "B" and s369["recommendedAnswer"] == "C" and s369["errata"]


def test_multi_choice_completeness_and_explanations():
    multis = _load("multi.json")
    assert len(multis) == 367
    assert [q["num"] for q in multis] == list(range(1, 368))
    added = 0
    for q in multis:
        assert q["id"] == f"M{q['num']}"
        assert q["type"] == "multi"
        assert q["revision"] in {"common", "added", "removed"}
        assert isinstance(q["inFall2026"], bool)
        if q["revision"] == "added":
            added += 1
        assert len(q["stem"].strip()) >= 5
        assert set(q["options"].keys()) == {"A", "B", "C", "D"}
        for key in ("officialAnswer", "recommendedAnswer"):
            ans = q[key]
            assert 2 <= len(ans) <= 4 and set(ans).issubset({"A", "B", "C", "D"}) and ans == "".join(sorted(ans)), f"Bad {key} on {q['id']}: {ans}"
        if q["recommendedAnswer"] != q["officialAnswer"]:
            assert q.get("errata") and len(q["errata"].strip()) >= 15, f"Missing errata explanation on {q['id']}"
        assert 1 <= q["topicId"] <= 15
        assert isinstance(q["principleIds"], list)
        assert all(1 <= pid <= 17 for pid in q["principleIds"])
        exp = q["explanation"]
        assert len(exp["basis"].strip()) >= 12, f"Thin basis on {q['id']}"
        assert len(exp["options"].strip()) >= 15, f"Thin options analysis on {q['id']}"
    assert added == 16


def test_essays_completeness_and_structured_answers():
    essays = _load("essays.json")
    assert len(essays) == 110
    assert [e["num"] for e in essays] == list(range(1, 111))
    hotspots = 0
    added = 0
    for e in essays:
        assert e["id"] == f"E{e['num']}"
        assert e["revision"] in {"common", "added", "removed"}
        assert isinstance(e["inFall2026"], bool)
        if e["revision"] == "added":
            added += 1
        assert len(e["title"].strip()) >= 4, f"Missing title on {e['id']}"
        assert len(e["materials"]) >= 1, f"Missing materials on {e['id']}"
        assert all(len(m["text"].strip()) >= 10 for m in e["materials"]), f"Short material on {e['id']}"
        assert len(e["topicIds"]) >= 1 and all(1 <= t <= 15 for t in e["topicIds"])
        assert isinstance(e["principleIds"], list) and all(1 <= p <= 17 for p in e["principleIds"])
        assert len(e["subQuestions"]) >= 1, f"No subQuestions on {e['id']}"
        for sq in e["subQuestions"]:
            assert len(sq["question"].strip()) >= 5
            assert len(sq["principleHint"].strip()) >= 6
            assert len(sq["keyPoints"]) >= 2, f"Too few keyPoints on {e['id']}"
            assert len(sq["analysis"].strip()) >= 40, f"Too short analysis on {e['id']}"
        if e.get("isRecentHotspot"):
            hotspots += 1
    assert hotspots >= 35, f"Expected recent hotspots (including E107-E110), found {hotspots}"
    assert added == 4


def test_knowledge_topics_principles_and_cloze_markers():
    kb = _load("knowledge.json")
    assert len(kb["topics"]) == 15
    assert [t["id"] for t in kb["topics"]] == list(range(1, 16))
    cloze_pat = re.compile(r"\{\{[^{}]+\}\}")
    for t in kb["topics"]:
        assert len(t["summary"].strip()) >= 15
        assert len(t["items"]) >= 3, f"Too few items in topic {t['id']}"
        topic_clozes = 0
        for item in t["items"]:
            assert item["heading"].strip()
            assert len(item["points"]) >= 1
            for pt in item["points"]:
                topic_clozes += len(cloze_pat.findall(pt))
        assert topic_clozes >= 5, f"Too few cloze markers in topic {t['id']}"

    assert len(kb["principles"]) == 17
    assert [p["id"] for p in kb["principles"]] == list(range(1, 18))
    for p in kb["principles"]:
        assert 1 <= p["topicId"] <= 15
        assert len(p["principleText"].strip()) >= 25
        assert len(p["methodology"].strip()) >= 15
        assert len(p["examTemplate"].strip()) >= 25
        assert cloze_pat.search(p["principleText"]) or cloze_pat.search(p["methodology"]), f"No cloze in principle {p['id']}"
