"""Merge enriched batches with lossless extracted raw PDF data into final production JSON files."""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
ENRICHED = BUILD / "enriched"
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)


def _merge_mcqs(raw_list: list[dict], prefix: str) -> list[dict]:
    enriched_by_id: dict[str, dict] = {}
    for f in sorted(ENRICHED.glob(f"{prefix}_*.json")):
        payload = json.loads(f.read_text(encoding="utf-8"))
        for it in payload.get("items", []):
            enriched_by_id[it["id"]] = it

    merged = []
    for raw in raw_list:
        qid = raw["id"]
        if qid not in enriched_by_id:
            raise ValueError(f"Missing enriched entry for {qid}")
        en = enriched_by_id[qid]
        rec_ans = re.sub(r"[^A-D]", "", str(en["recommendedAnswer"]).upper())
        if raw["type"] == "multi":
            rec_ans = "".join(sorted(set(rec_ans)))
        has_errata = rec_ans != raw["officialAnswer"]
        errata_text = (en.get("errata") or "").strip() if has_errata else None
        if has_errata and not errata_text:
            raise ValueError(f"Missing errata explanation for {qid}")

        notes = [n for n in [raw.get("printNote"), en.get("printNoteExtra")] if n and str(n).strip()]
        merged.append({
            "id": qid,
            "num": raw["num"],
            "type": raw["type"],
            "stem": raw["stem"],
            "options": raw["options"],
            "officialAnswer": raw["officialAnswer"],
            "recommendedAnswer": rec_ans,
            "errata": errata_text,
            "printNote": " ".join(notes) if notes else None,
            "topicId": int(en["topicId"]),
            "principleIds": sorted({int(x) for x in en.get("principleIds", []) if 1 <= int(x) <= 17}),
            "duplicateGroup": raw.get("duplicateGroup"),
            "isPrimary": raw.get("isPrimary", True),
            "duplicatePeers": raw.get("duplicatePeers", []),
            "revision": raw.get("revision", "common"),
            "inFall2026": raw.get("inFall2026", True),
            "explanation": {
                "basis": str(en["basis"]).strip(),
                "options": str(en["optionsAnalysis"]).strip(),
                "tip": str(en["tip"]).strip() if en.get("tip") else None,
            },
        })
    return merged


def _merge_essays(raw_essays: list[dict]) -> list[dict]:
    enriched_by_id: dict[str, dict] = {}
    for f in sorted(ENRICHED.glob("essays_*.json")):
        payload = json.loads(f.read_text(encoding="utf-8"))
        for it in payload.get("items", []):
            enriched_by_id[it["id"]] = it

    merged = []
    for raw in raw_essays:
        eid = raw["id"]
        if eid not in enriched_by_id:
            raise ValueError(f"Missing enriched essay {eid}")
        en = enriched_by_id[eid]
        merged.append({
            "id": eid,
            "num": raw["num"],
            "title": str(en["title"]).strip(),
            "materials": [
                {"label": str(m["label"]).strip(), "text": str(m["text"]).strip()}
                for m in en["materials"]
            ],
            "topicIds": sorted({int(x) for x in en.get("topicIds", []) if 1 <= int(x) <= 15}) or [1],
            "principleIds": sorted({int(x) for x in en.get("principleIds", []) if 1 <= int(x) <= 17}),
            "isRecentHotspot": bool(en.get("isRecentHotspot")),
            "hotspotTag": str(en["hotspotTag"]).strip() if en.get("hotspotTag") else None,
            "revision": raw.get("revision", "common"),
            "inFall2026": raw.get("inFall2026", True),
            "subQuestions": [
                {
                    "label": str(sq["label"]).strip(),
                    "question": str(sq["question"]).strip(),
                    "scoreHint": str(sq["scoreHint"]).strip() if sq.get("scoreHint") else None,
                    "principleHint": str(sq["principleHint"]).strip(),
                    "keyPoints": [str(kp).strip() for kp in sq["keyPoints"] if str(kp).strip()],
                    "analysis": str(sq["analysis"]).strip(),
                }
                for sq in en["subQuestions"]
            ],
        })
    return merged


def _merge_knowledge() -> dict:
    topics = []
    for f in sorted(ENRICHED.glob("topics_*.json")):
        payload = json.loads(f.read_text(encoding="utf-8"))
        topics.extend(payload.get("topics", []))
    topics.sort(key=lambda t: int(t["id"]))
    if [int(t["id"]) for t in topics] != list(range(1, 16)):
        raise ValueError(f"Invalid topic IDs: {[t['id'] for t in topics]}")

    p_file = ENRICHED / "principles_all.json"
    principles = json.loads(p_file.read_text(encoding="utf-8"))["principles"]
    principles.sort(key=lambda p: int(p["id"]))
    if [int(p["id"]) for p in principles] != list(range(1, 18)):
        raise ValueError(f"Invalid principle IDs: {[p['id'] for p in principles]}")

    return {"topics": topics, "principles": principles}


def main() -> None:
    raw_single = json.loads((BUILD / "raw_single.json").read_text(encoding="utf-8"))
    raw_multi = json.loads((BUILD / "raw_multi.json").read_text(encoding="utf-8"))
    raw_essays = json.loads((BUILD / "raw_essays.json").read_text(encoding="utf-8"))

    singles = _merge_mcqs(raw_single, "single")
    multis = _merge_mcqs(raw_multi, "multi")
    essays = _merge_essays(raw_essays)
    knowledge = _merge_knowledge()

    meta = {
        "title": "马克思主义基本原理 · 期末复习与刷题站",
        "edition": "依据《马克思主义基本原理（2023年版）》与 2026 秋季修订题库整理",
        "counts": {
            "single": len(singles),
            "singleUnique": sum(1 for q in singles if q["isPrimary"]),
            "multi": len(multis),
            "multiUnique": sum(1 for q in multis if q["isPrimary"]),
            "essays": len(essays),
            "essaysHotspot": sum(1 for e in essays if e["isRecentHotspot"]),
            "topics": len(knowledge["topics"]),
            "principles": len(knowledge["principles"]),
            "errataSingle": sum(1 for q in singles if q["errata"]),
            "errataMulti": sum(1 for q in multis if q["errata"]),
            "fallAddedSingle": sum(1 for q in singles if q["revision"] == "added"),
            "fallAddedMulti": sum(1 for q in multis if q["revision"] == "added"),
            "fallAddedEssays": sum(1 for e in essays if e["revision"] == "added"),
            "fallRemovedSingle": sum(1 for q in singles if q["revision"] == "removed"),
            "fallRemovedMulti": sum(1 for q in multis if q["revision"] == "removed"),
            "fallRemovedEssays": sum(1 for e in essays if e["revision"] == "removed"),
            "fallInBankSingle": sum(1 for q in singles if q["inFall2026"]),
            "fallInBankMulti": sum(1 for q in multis if q["inFall2026"]),
            "fallInBankEssays": sum(1 for e in essays if e["inFall2026"]),
        },
        "revisionSummary": {
            "baseEdition": "2026年春季学期修订",
            "currentEdition": "2026年秋季学期修订",
            "addedTotal": (
                sum(1 for q in singles if q["revision"] == "added")
                + sum(1 for q in multis if q["revision"] == "added")
                + sum(1 for e in essays if e["revision"] == "added")
            ),
            "removedTotal": (
                sum(1 for q in singles if q["revision"] == "removed")
                + sum(1 for q in multis if q["revision"] == "removed")
                + sum(1 for e in essays if e["revision"] == "removed")
            ),
        },
        "topics": [
            {"id": t["id"], "code": t["code"], "title": t["title"], "short": t["short"]}
            for t in knowledge["topics"]
        ],
        "principles": [
            {"id": p["id"], "title": p["title"], "topicId": p["topicId"]}
            for p in knowledge["principles"]
        ],
    }

    (DATA / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (DATA / "single.json").write_text(json.dumps(singles, ensure_ascii=False), encoding="utf-8")
    (DATA / "multi.json").write_text(json.dumps(multis, ensure_ascii=False), encoding="utf-8")
    (DATA / "essays.json").write_text(json.dumps(essays, ensure_ascii=False), encoding="utf-8")
    (DATA / "knowledge.json").write_text(json.dumps(knowledge, ensure_ascii=False), encoding="utf-8")

    print("MERGED OK:", json.dumps(meta["counts"], ensure_ascii=False))


if __name__ == "__main__":
    main()
