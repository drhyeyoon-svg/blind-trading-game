#!/usr/bin/env python3
"""
실행 방법:
  프로젝트 루트에서
  python scripts/generate_manifest.py
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

MIN_ROWS = 90
REQUIRED_PRICE_COLUMNS = {"open", "high", "low", "close"}


def to_display_name(file_id: str) -> str:
    return " ".join(part.capitalize() for part in file_id.split("_"))


def normalize_header(header: str) -> str:
    return header.strip().lower().lstrip("\ufeff")


def is_valid_csv(csv_path: Path) -> bool:
    try:
        with csv_path.open("r", encoding="utf-8", newline="") as file:
            reader = csv.reader(file)
            header_row = next(reader, None)

            if header_row is None:
                return False

            headers = {normalize_header(column) for column in header_row if column.strip()}

            if not headers:
                return False

            has_date_column = "date" in headers or "time" in headers
            has_price_columns = REQUIRED_PRICE_COLUMNS.issubset(headers)

            if not has_date_column or not has_price_columns:
                return False

            row_count = sum(1 for _ in reader)
            return row_count >= MIN_ROWS
    except OSError:
        return False


def infer_market_currency(file_id: str, ticker: str | None = None) -> tuple[str, str]:
    if ticker and (ticker.endswith(".KS") or ticker.endswith(".KQ")):
        return "KR", "KRW"
    if file_id.startswith("kr_"):
        return "KR", "KRW"
    return "US", "USD"


def build_manifest_entry(csv_path: Path, ticker: str | None = None) -> dict[str, str]:
    file_id = csv_path.stem
    market, currency = infer_market_currency(file_id, ticker)

    entry: dict[str, str] = {
        "id": file_id,
        "displayName": to_display_name(file_id),
        "csvPath": f"/data/{csv_path.name}",
        "market": market,
        "currency": currency,
    }

    if ticker:
        entry["ticker"] = ticker

    return entry


def generate_manifest(
    data_dir: Path, ticker_by_id: dict[str, str] | None = None
) -> list[dict[str, str]]:
    ticker_by_id = ticker_by_id or {}
    entries: list[dict[str, str]] = []

    for csv_path in sorted(data_dir.glob("*.csv")):
        if not is_valid_csv(csv_path):
            continue

        entries.append(build_manifest_entry(csv_path, ticker_by_id.get(csv_path.stem)))

    return entries


def main() -> None:
    project_root = Path(__file__).resolve().parent.parent
    data_dir = project_root / "public" / "data"
    manifest_path = data_dir / "manifest.json"

    data_dir.mkdir(parents=True, exist_ok=True)

    entries = generate_manifest(data_dir)

    with manifest_path.open("w", encoding="utf-8") as file:
        json.dump(entries, file, ensure_ascii=False, indent=2)
        file.write("\n")

    print(f"[MANIFEST] saved {len(entries)} entries -> {manifest_path}")


if __name__ == "__main__":
    main()
