import {
  inferMarketCurrency,
  marketDataSources,
  normalizeMarketDataSource,
  type Market,
  type Currency,
  type MarketDataSource,
} from "@/data/marketDataSources";

type ManifestEntryRecord = Record<string, unknown>;

function isManifestEntryRecord(value: unknown): value is ManifestEntryRecord {
  return typeof value === "object" && value !== null;
}

function parseOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseMarket(value: unknown): Market | undefined {
  if (value === "KR" || value === "US" || value === "OTHER") {
    return value;
  }

  return undefined;
}

function parseCurrency(value: unknown): Currency | undefined {
  if (value === "KRW" || value === "USD") {
    return value;
  }

  return undefined;
}

function parseManifestEntry(value: unknown): MarketDataSource | null {
  if (!isManifestEntryRecord(value)) {
    return null;
  }

  const id = parseOptionalString(value.id) ?? "";
  const displayName = parseOptionalString(value.displayName) ?? "";
  const csvPath = parseOptionalString(value.csvPath) ?? "";

  if (!id || !displayName || !csvPath) {
    return null;
  }

  const source: MarketDataSource = {
    id,
    displayName,
    csvPath,
    jsonPath: parseOptionalString(value.jsonPath),
    ticker: parseOptionalString(value.ticker),
    market: parseMarket(value.market),
    currency: parseCurrency(value.currency),
  };

  return normalizeMarketDataSource(source);
}

export async function loadMarketDataSourcesFromManifest(): Promise<
  MarketDataSource[]
> {
  try {
    const response = await fetch("/data/manifest.json");

    if (!response.ok) {
      throw new Error(`manifest.json HTTP ${response.status}`);
    }

    const data: unknown = await response.json();

    if (!Array.isArray(data)) {
      throw new Error("manifest.json must be an array");
    }

    const sources: MarketDataSource[] = [];

    for (const item of data) {
      const source = parseManifestEntry(item);
      if (source) {
        sources.push(source);
      }
    }

    if (sources.length === 0) {
      throw new Error("manifest.json has no valid entries");
    }

    console.info(`[manifest] loaded ${sources.length} data source candidates`);
    return sources;
  } catch (error) {
    console.warn(
      "[manifest] failed to load manifest.json, using fallback marketDataSources",
      error
    );
    return marketDataSources.map(normalizeMarketDataSource);
  }
}
