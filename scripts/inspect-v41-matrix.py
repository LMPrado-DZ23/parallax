"""Inspect the canonical V4.1 matrix without changing its state."""
import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path


def inspect(path):
    data = path.read_bytes()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        rows = list(reader)
        required = {"ID", "Estado V4", "Prioridade", "ID atômico vinculado", "Vínculo atômico"}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError("Missing matrix columns")
    ids = [row["ID"] for row in rows]
    if not all(ids) or len(ids) != len(set(ids)):
        raise ValueError("Empty or duplicate matrix ID")
    priorities = Counter(row.get('Prioridade', '') for row in rows)
    return {"sha256": hashlib.sha256(data).hexdigest(), "rows": len(rows),
            "states": dict(Counter(row["Estado V4"] for row in rows)),
            "priorities": dict(priorities),
            "rows_with_atomic_id": sum(bool(row["ID atômico vinculado"].strip()) for row in rows),
            "functional_progress": "NOT_VERIFIED"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("matrix", type=Path)
    print(json.dumps(inspect(parser.parse_args().matrix), ensure_ascii=False, indent=2))
