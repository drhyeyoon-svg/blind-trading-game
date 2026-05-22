import type { Candle } from "./sampleCandles";
import type { MarketDataSource } from "./marketDataSources";

type RawCandleRecord = Record<string, unknown>;

const HEADER_ALIASES: Record<string, "time" | "open" | "high" | "low" | "close" | "volume"> = {
  date: "time",
  time: "time",
  날짜: "time",
  open: "open",
  시가: "open",
  high: "high",
  고가: "high",
  low: "low",
  저가: "low",
  close: "close",
  종가: "close",
  volume: "volume",
  거래량: "volume",
};

function isRawCandleRecord(value: unknown): value is RawCandleRecord {
  return typeof value === "object" && value !== null;
}

function normalizeHeader(header: string): string {
  const trimmed = header.trim().replace(/^\ufeff/, "");
  const lower = trimmed.toLowerCase();

  return HEADER_ALIASES[lower] ?? HEADER_ALIASES[trimmed] ?? lower;
}

function parseNumericField(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.trim().replace(/,/g, "").replace(/"/g, "");
    return Number(normalized);
  }

  if (value === undefined || value === null) {
    return Number.NaN;
  }

  return Number(String(value).replace(/,/g, ""));
}

function normalizeDateValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  const trimmed = String(value).trim().replace(/"/g, "");
  if (!trimmed) {
    return "";
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  if (/^\d{4}\/\d{2}\/\d{2}$/.test(trimmed)) {
    return trimmed.replace(/\//g, "-");
  }

  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return trimmed;
}

function extractTimeField(raw: RawCandleRecord): unknown {
  if (raw.time !== undefined && raw.time !== null && String(raw.time).trim() !== "") {
    return raw.time;
  }

  if (raw.date !== undefined && raw.date !== null && String(raw.date).trim() !== "") {
    return raw.date;
  }

  return "";
}

function parseCandleRecord(raw: RawCandleRecord): Candle | null {
  const time = normalizeDateValue(extractTimeField(raw));
  const open = parseNumericField(raw.open);
  const high = parseNumericField(raw.high);
  const low = parseNumericField(raw.low);
  const close = parseNumericField(raw.close);

  if (
    !time ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  const candle: Candle = {
    time,
    open,
    high,
    low,
    close,
  };

  if (raw.volume !== undefined && raw.volume !== null && raw.volume !== "") {
    const volume = parseNumericField(raw.volume);
    if (Number.isFinite(volume) && volume >= 0) {
      candle.volume = volume;
    }
  }

  return candle;
}

function sortCandles(candles: Candle[]): Candle[] {
  return [...candles].sort((a, b) => a.time.localeCompare(b.time));
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      fields.push(current);
      current = "";
      continue;
    }

    current += char;
  }

  fields.push(current);
  return fields;
}

function parseCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(parseCsvLine);
}

function parseCandle(raw: unknown): Candle | null {
  if (!isRawCandleRecord(raw)) {
    return null;
  }

  return parseCandleRecord(raw);
}

export async function loadCandlesFromJson(path: string): Promise<Candle[]> {
  const response = await fetch(path);

  if (!response.ok) {
    throw new Error(`Failed to load candles from ${path}: ${response.status}`);
  }

  const data: unknown = await response.json();

  if (!Array.isArray(data)) {
    throw new Error("Invalid candle data: expected an array");
  }

  const candles: Candle[] = [];

  for (const item of data) {
    const candle = parseCandle(item);
    if (candle) {
      candles.push(candle);
    }
  }

  return sortCandles(candles);
}

export function parseCandlesFromCsvText(csvText: string): Candle[] {
  const rows = parseCsv(csvText);

  if (rows.length < 2) {
    throw new Error("Invalid CSV: expected header row and at least one data row");
  }

  const headers = rows[0].map(normalizeHeader);
  const candles: Candle[] = [];

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const record: RawCandleRecord = {};

    for (let columnIndex = 0; columnIndex < headers.length; columnIndex += 1) {
      const key = headers[columnIndex];
      const value = row[columnIndex];

      if (value !== undefined) {
        record[key] = value;
      }
    }

    const candle = parseCandleRecord(record);
    if (candle) {
      candles.push(candle);
    }
  }

  return sortCandles(candles);
}

export async function loadCandlesFromCsv(path: string): Promise<Candle[]> {
  const response = await fetch(path);

  if (!response.ok) {
    throw new Error(`Failed to load candles from ${path}: ${response.status}`);
  }

  const text = await response.text();
  return parseCandlesFromCsvText(text);
}

export async function loadCandlesFromSource(
  source: MarketDataSource
): Promise<Candle[] | null> {
  if (source.csvPath) {
    try {
      const csvCandles = await loadCandlesFromCsv(source.csvPath);
      if (csvCandles.length > 0) {
        return csvCandles;
      }
    } catch {
      // CSV 로딩 실패 시 JSON 시도
    }
  }

  if (source.jsonPath) {
    try {
      const jsonCandles = await loadCandlesFromJson(source.jsonPath);
      if (jsonCandles.length > 0) {
        return jsonCandles;
      }
    } catch {
      // JSON 로딩 실패
    }
  }

  return null;
}
