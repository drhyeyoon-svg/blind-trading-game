import { NextResponse } from "next/server";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FALLBACK_RATE = 1350;
const FRANKFURTER_URL =
  "https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW";

type ExchangeRateCache = {
  rate: number;
  date: string;
  fetchedAt: number;
};

type FrankfurterResponse = {
  base?: string;
  date?: string;
  rates?: {
    KRW?: number;
  };
};

type ExchangeRatePayload = {
  base: "USD";
  target: "KRW";
  rate: number;
  date: string;
  source: string;
  cached: boolean;
  fallback?: boolean;
  stale?: boolean;
};

let cache: ExchangeRateCache | null = null;

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

function isCacheValid(entry: ExchangeRateCache): boolean {
  return Date.now() - entry.fetchedAt < CACHE_TTL_MS;
}

function buildResponse(payload: ExchangeRatePayload) {
  return NextResponse.json(payload);
}

async function fetchFrankfurterRate(): Promise<{ rate: number; date: string }> {
  const response = await fetch(FRANKFURTER_URL, {
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Frankfurter HTTP ${response.status}`);
  }

  const data = (await response.json()) as FrankfurterResponse;
  const rate = data.rates?.KRW;
  const date = data.date;

  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("Invalid KRW rate from Frankfurter");
  }

  if (!date || typeof date !== "string") {
    throw new Error("Invalid date from Frankfurter");
  }

  return { rate, date };
}

export async function GET() {
  if (cache && isCacheValid(cache)) {
    return buildResponse({
      base: "USD",
      target: "KRW",
      rate: cache.rate,
      date: cache.date,
      source: "Frankfurter",
      cached: true,
    });
  }

  try {
    const { rate, date } = await fetchFrankfurterRate();

    cache = {
      rate,
      date,
      fetchedAt: Date.now(),
    };

    return buildResponse({
      base: "USD",
      target: "KRW",
      rate,
      date,
      source: "Frankfurter",
      cached: false,
    });
  } catch (error) {
    console.warn("[exchange-rate] Frankfurter fetch failed", error);

    if (cache) {
      return buildResponse({
        base: "USD",
        target: "KRW",
        rate: cache.rate,
        date: cache.date,
        source: "Frankfurter stale cache",
        cached: true,
        stale: true,
      });
    }

    return buildResponse({
      base: "USD",
      target: "KRW",
      rate: FALLBACK_RATE,
      date: getTodayDateString(),
      source: "fallback",
      cached: false,
      fallback: true,
    });
  }
}
