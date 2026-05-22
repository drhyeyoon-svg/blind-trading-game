export type Market = "KR" | "US" | "OTHER";
export type Currency = "KRW" | "USD";

export type MarketDataSource = {
  id: string;
  displayName: string;
  csvPath?: string;
  jsonPath?: string;
  ticker?: string;
  market?: Market;
  currency?: Currency;
};

export function inferMarketCurrency(
  source: Pick<MarketDataSource, "id" | "ticker" | "market" | "currency">
): { market: Market; currency: Currency } {
  if (source.market && source.currency) {
    return { market: source.market, currency: source.currency };
  }

  const ticker = source.ticker ?? "";

  if (
    ticker.endsWith(".KS") ||
    ticker.endsWith(".KQ") ||
    source.id.startsWith("kr_")
  ) {
    return { market: "KR", currency: "KRW" };
  }

  return { market: "US", currency: "USD" };
}

export function normalizeMarketDataSource(
  source: MarketDataSource
): MarketDataSource {
  const { market, currency } = inferMarketCurrency(source);

  return {
    ...source,
    market,
    currency,
  };
}

export const marketDataSources: MarketDataSource[] = [
  {
    id: "samsung",
    displayName: "삼성전자",
    csvPath: "/data/samsung.csv",
    jsonPath: "/data/samsung.json",
    ticker: "005930.KS",
    market: "KR",
    currency: "KRW",
  },
  {
    id: "tesla",
    displayName: "Tesla",
    csvPath: "/data/tesla.csv",
    jsonPath: "/data/tesla.json",
    ticker: "TSLA",
    market: "US",
    currency: "USD",
  },
  {
    id: "nvidia",
    displayName: "NVIDIA",
    csvPath: "/data/nvidia.csv",
    jsonPath: "/data/nvidia.json",
    ticker: "NVDA",
    market: "US",
    currency: "USD",
  },
];
