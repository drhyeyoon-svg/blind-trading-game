#!/usr/bin/env python3
"""
실행 방법:
  1. 의존성 설치
     pip install yfinance pandas

  2. 프로젝트 루트에서 실행
     python scripts/download_stock_csv.py

  3. 생성 위치
     public/data/*.csv
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import pandas as pd
import yfinance as yf

STOCKS: dict[str, str] = {
    # Mega-cap / AI / Big Tech
    "apple": "AAPL",
    "microsoft": "MSFT",
    "nvidia": "NVDA",
    "alphabet_a": "GOOGL",
    "alphabet_c": "GOOG",
    "amazon": "AMZN",
    "meta": "META",
    "tesla": "TSLA",
    "broadcom": "AVGO",
    "oracle": "ORCL",
    "adobe": "ADBE",
    "salesforce": "CRM",
    "netflix": "NFLX",
    "amd": "AMD",
    "intel": "INTC",
    "qualcomm": "QCOM",
    "texas_instruments": "TXN",
    "micron": "MU",
    # Semiconductors / Hardware / AI infra
    "asml": "ASML",
    "tsmc": "TSM",
    "arm": "ARM",
    "applied_materials": "AMAT",
    "lam_research": "LRCX",
    "kla": "KLAC",
    "nxp": "NXPI",
    "onsemi": "ON",
    "monolithic_power": "MPWR",
    "microchip": "MCHP",
    "analog_devices": "ADI",
    "teradyne": "TER",
    "entegra": "ENTG",
    "coherent": "COHR",
    "supermicro": "SMCI",
    "dell": "DELL",
    "hp_enterprise": "HPE",
    "western_digital": "WDC",
    # Software / Cloud / Cybersecurity / AI software
    "palantir": "PLTR",
    "snowflake": "SNOW",
    "datadog": "DDOG",
    "cloudflare": "NET",
    "mongodb": "MDB",
    "atlassian": "TEAM",
    "servicenow": "NOW",
    "paloalto": "PANW",
    "crowdstrike": "CRWD",
    "zscaler": "ZS",
    "okta": "OKTA",
    "sentinelone": "S",
    "uipath": "PATH",
    "c3ai": "AI",
    "soundhound": "SOUN",
    "applovin": "APP",
    "unity": "U",
    "roblox": "RBLX",
    # Internet / Platform / E-commerce / Ads
    "uber": "UBER",
    "lyft": "LYFT",
    "airbnb": "ABNB",
    "doordash": "DASH",
    "booking": "BKNG",
    "expedia": "EXPE",
    "pinterest": "PINS",
    "snap": "SNAP",
    "reddit": "RDDT",
    "spotify": "SPOT",
    "roku": "ROKU",
    "trade_desk": "TTD",
    "etsy": "ETSY",
    "fiverr": "FVRR",
    "sea_ltd": "SE",
    "mercadolibre": "MELI",
    "alibaba": "BABA",
    "pdd": "PDD",
    # EV / Auto / Battery / Solar
    "rivian": "RIVN",
    "lucid": "LCID",
    "nio": "NIO",
    "xpeng": "XPEV",
    "li_auto": "LI",
    "byd": "BYDDF",
    "ford": "F",
    "general_motors": "GM",
    "toyota": "TM",
    "honda": "HMC",
    "stellantis": "STLA",
    "ferrari": "RACE",
    "mobileye": "MBLY",
    "quantumscape": "QS",
    "chargepoint": "CHPT",
    "blink_charging": "BLNK",
    "enphase": "ENPH",
    "solaredge": "SEDG",
    # Meme / Crypto proxy / Fintech / High volatility
    "gamestop": "GME",
    "amc": "AMC",
    "blackberry": "BB",
    "koss": "KOSS",
    "robinhood": "HOOD",
    "coinbase": "COIN",
    "microstrategy": "MSTR",
    "riot": "RIOT",
    "marathon_digital": "MARA",
    "cleanspark": "CLSK",
    "hut8": "HUT",
    "bit_digital": "BTBT",
    "sofi": "SOFI",
    "upstart": "UPST",
    "affirm": "AFRM",
    "opendoor": "OPEN",
    "carvana": "CVNA",
    "beyond_meat": "BYND",
    # Biotech / Healthcare / Genomics / Medtech
    "moderna": "MRNA",
    "biontech": "BNTX",
    "novavax": "NVAX",
    "biogen": "BIIB",
    "regeneron": "REGN",
    "vertex": "VRTX",
    "illumina": "ILMN",
    "crispr": "CRSP",
    "editas": "EDIT",
    "intellia": "NTLA",
    "beam": "BEAM",
    "pacbio": "PACB",
    "ginkgo": "DNA",
    "twist": "TWST",
    "recursion": "RXRX",
    "teladoc": "TDOC",
    "intuitive_surgical": "ISRG",
    "dexcom": "DXCM",
    # Energy / Materials / Commodities
    "exxon": "XOM",
    "chevron": "CVX",
    "conocophillips": "COP",
    "occidental": "OXY",
    "schlumberger": "SLB",
    "halliburton": "HAL",
    "baker_hughes": "BKR",
    "eog": "EOG",
    "marathon_petroleum": "MPC",
    "valero": "VLO",
    "cheniere": "LNG",
    "freeport": "FCX",
    "newmont": "NEM",
    "cleveland_cliffs": "CLF",
    "alcoa": "AA",
    "albemarle": "ALB",
    "lithium_americas": "LAC",
    "mp_materials": "MP",
    # Consumer / Media / Retail / Brands
    "lululemon": "LULU",
    "nike": "NKE",
    "starbucks": "SBUX",
    "mcdonalds": "MCD",
    "chipotle": "CMG",
    "costco": "COST",
    "walmart": "WMT",
    "target": "TGT",
    "home_depot": "HD",
    "lowes": "LOW",
    "disney": "DIS",
    "paramount": "PARA",
    "warner_bros_discovery": "WBD",
    "sony": "SONY",
    "nintendo": "NTDOY",
    "estee_lauder": "EL",
    "celsius": "CELH",
    "crocs": "CROX",
    # Finance / Payments / Industrial / Defense
    "jpmorgan": "JPM",
    "bank_of_america": "BAC",
    "citigroup": "C",
    "goldman_sachs": "GS",
    "morgan_stanley": "MS",
    "schwab": "SCHW",
    "amex": "AXP",
    "visa": "V",
    "mastercard": "MA",
    "paypal": "PYPL",
    "nubank": "NU",
    "interactive_brokers": "IBKR",
    "kkr": "KKR",
    "blackstone": "BX",
    "blackrock": "BLK",
    "caterpillar": "CAT",
    "deere": "DE",
    "boeing": "BA",
    # Korea: KOSPI / KOSDAQ
    "kr_samsung_electronics": "005930.KS",
    "kr_sk_hynix": "000660.KS",
    "kr_naver": "035420.KS",
    "kr_kakao": "035720.KS",
    "kr_hyundai_motor": "005380.KS",
    "kr_kia": "000270.KS",
    "kr_lg_chem": "051910.KS",
    "kr_lg_energy_solution": "373220.KS",
    "kr_samsung_sdi": "006400.KS",
    "kr_samsung_biologics": "207940.KS",
    "kr_celltrion": "068270.KS",
    "kr_hyundai_mobis": "012330.KS",
    "kr_samsung_ct": "028260.KS",
    "kr_kb_financial": "105560.KS",
    "kr_shinhan_financial": "055550.KS",
    "kr_ecopro": "086520.KQ",
    "kr_ecopro_bm": "247540.KQ",
    "kr_celltrion_healthcare": "091990.KQ",
    "kr_alteogen": "196170.KQ",
    "kr_ncsoft": "036570.KS",
}

START_DATE = "2015-01-01"
OUTPUT_COLUMNS = ["date", "open", "high", "low", "close", "volume"]


def flatten_columns(df: pd.DataFrame) -> pd.DataFrame:
    frame = df.copy()

    if isinstance(frame.columns, pd.MultiIndex):
        frame.columns = frame.columns.get_level_values(0).astype(str)
    else:
        frame.columns = [str(column) for column in frame.columns]

    return frame


def find_column(df: pd.DataFrame, candidates: list[str]) -> str | None:
    lookup = {str(column).lower(): str(column) for column in df.columns}

    for candidate in candidates:
        match = lookup.get(candidate.lower())
        if match is not None:
            return match

    return None


def to_date_strings(values) -> pd.Series:
    datetimes = pd.to_datetime(values, errors="coerce")

    if isinstance(datetimes, pd.DatetimeIndex):
        datetimes = pd.Series(datetimes.to_numpy(), index=range(len(datetimes)))

    return datetimes.dt.strftime("%Y-%m-%d")


def extract_date_values(frame: pd.DataFrame):
    date_column = find_column(frame, ["date", "datetime"])

    if date_column is not None:
        return frame[date_column]

    for column in frame.columns:
        if column.lower() in {"date", "datetime", "index"}:
            return frame[column]

    if isinstance(frame.index, pd.DatetimeIndex):
        return frame.index

    return frame.index


def normalize_downloaded_frame(df: pd.DataFrame) -> pd.DataFrame:
    frame = flatten_columns(df)

    if isinstance(frame.index, pd.DatetimeIndex) or frame.index.name is not None:
        frame = flatten_columns(frame.reset_index())

    open_column = find_column(frame, ["open"])
    high_column = find_column(frame, ["high"])
    low_column = find_column(frame, ["low"])
    close_column = find_column(frame, ["close"])
    volume_column = find_column(frame, ["volume"])

    if not all([open_column, high_column, low_column, close_column]):
        return pd.DataFrame(columns=OUTPUT_COLUMNS)

    volume_values = (
        frame[volume_column]
        if volume_column is not None
        else pd.Series(0, index=frame.index)
    )

    output = pd.DataFrame(
        {
            "date": to_date_strings(extract_date_values(frame)),
            "open": pd.to_numeric(frame[open_column], errors="coerce"),
            "high": pd.to_numeric(frame[high_column], errors="coerce"),
            "low": pd.to_numeric(frame[low_column], errors="coerce"),
            "close": pd.to_numeric(frame[close_column], errors="coerce"),
            "volume": pd.to_numeric(volume_values, errors="coerce").fillna(0).astype("int64"),
        }
    )

    output = output.dropna(subset=["date", "open", "high", "low", "close"])
    output = output.sort_values("date").reset_index(drop=True)

    return output[OUTPUT_COLUMNS]


def download_stock(name: str, ticker: str, output_dir: Path, end_date: str) -> None:
    print(f"Downloading {name} ({ticker})...")

    try:
        df = yf.download(
            ticker,
            start=START_DATE,
            end=end_date,
            auto_adjust=False,
            progress=False,
        )
    except Exception as error:
        print(f"[FAIL] {name} ({ticker}): download error - {error}")
        return

    if df is None or df.empty:
        print(f"[FAIL] {name} ({ticker}): empty data")
        return

    output = normalize_downloaded_frame(df)

    if output.empty:
        print(f"[FAIL] {name} ({ticker}): no valid rows after cleaning")
        return

    output_path = output_dir / f"{name}.csv"
    output.to_csv(output_path, index=False)
    print(f"[OK] {name} ({ticker}): saved {len(output)} rows -> {output_path}")


def main() -> None:
    project_root = Path(__file__).resolve().parent.parent
    output_dir = project_root / "public" / "data"
    output_dir.mkdir(parents=True, exist_ok=True)

    end_date = datetime.now().strftime("%Y-%m-%d")

    for name, ticker in STOCKS.items():
        download_stock(name, ticker, output_dir, end_date)

    from generate_manifest import generate_manifest
    import json

    entries = generate_manifest(output_dir, ticker_by_id=STOCKS)
    manifest_path = output_dir / "manifest.json"

    with manifest_path.open("w", encoding="utf-8") as file:
        json.dump(entries, file, ensure_ascii=False, indent=2)
        file.write("\n")

    print(f"[MANIFEST] saved {len(entries)} entries -> {manifest_path}")


if __name__ == "__main__":
    main()
