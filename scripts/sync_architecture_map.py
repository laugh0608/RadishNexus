"""Check or refresh the discovery summary without changing review decisions."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAP = "docs/architecture/architecture-map.html"
TOPIC = "](adr/0025-project-and-channel-discovery.md)"


def discovery_note(topics: str) -> str:
    rows = [line for line in topics.splitlines() if line.startswith("|") and TOPIC in line]
    if len(rows) != 1:
        raise ValueError("docs/topics.md 应有唯一的 ADR-0025 专题行")
    cells = rows[0].strip("|").split("|")
    if len(cells) != 3 or TOPIC not in cells[0]:
        raise ValueError("ADR-0025 须保留三列专题结构")
    match = re.fullmatch(r"M1，([^<>\[\]]+)\[[^\]]+\]\(status/reviews/[^)]+\)", cells[1].strip())
    if not match or not match[1].strip():
        raise ValueError("ADR-0025 第二列应为 M1、纯文本摘要和验收链接")
    return match[1].strip()


def render(document: str, topics: str) -> str:
    note = discovery_note(topics)
    blocks = list(re.finditer(r'<script\b[^>]*\bid="map-data"[^>]*>(.*?)</script>', document, re.S))
    if len(blocks) != 1:
        raise ValueError("需要唯一的 map-data 数据块")
    block = blocks[0]
    nodes = [node for node in json.loads(block[1])["nodes"] if node["id"] == "discovery"]
    if len(nodes) != 1 or nodes[0]["stage"] != "M1" or not isinstance(nodes[0]["note"], str):
        raise ValueError("需要唯一的 M1 discovery 节点及其 note")
    node = nodes[0]
    if node["note"] == note:
        return document

    # Only rewrite this one compact JSON object. Refuse unfamiliar formatting.
    old = json.dumps(node, ensure_ascii=False)
    if block[1].count(old) != 1:
        raise ValueError("discovery 节点格式已变化，须先复核写入范围")
    new = json.dumps({**node, "note": note}, ensure_ascii=False).replace("<", r"\u003c")
    start = block.start(1) + block[1].index(old)
    return document[:start] + new + document[start + len(old):]


def sync(root: Path, *, write: bool = False) -> None:
    path = root / MAP
    original = path.read_bytes()
    output = render(original.decode(), (root / "docs/topics.md").read_text(encoding="utf-8")).encode()
    if output == original:
        return
    if not write:
        raise ValueError("discovery 摘要已过期，请运行 python3 scripts/sync_architecture_map.py --write")
    if path.is_symlink() or path.read_bytes() != original:
        raise ValueError("架构图为符号链接或在同步期间变化，未写入")
    path.write_bytes(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="更新 discovery 的 note")
    try:
        sync(ROOT, write=parser.parse_args().write)
    except (OSError, KeyError, TypeError, ValueError) as exc:
        sys.exit(f"{MAP}: {exc}")
