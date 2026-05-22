export type SavedGameResult = {
  id: string;
  playedAt: string;
  userMode: "guest";
  symbolName: string;
  sourceId?: string;
  market?: "KR" | "US" | "OTHER";
  currency?: "KRW" | "USD";
  startDate: string;
  endDate: string;
  regimeLabel: string;
  finalEquity: number;
  initialEquity: number;
  returnRate: number;
  realizedReturnRate: number;
  tradeCount: number;
  winRate: number;
  bestTradeReturn?: number;
  worstTradeReturn?: number;
};

const STORAGE_KEY = "blindTradingGameResults";

function createResultId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `game-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isSavedGameResult(value: unknown): value is SavedGameResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;

  return (
    typeof record.id === "string" &&
    typeof record.playedAt === "string" &&
    record.userMode === "guest" &&
    typeof record.symbolName === "string" &&
    typeof record.startDate === "string" &&
    typeof record.endDate === "string" &&
    typeof record.regimeLabel === "string" &&
    typeof record.finalEquity === "number" &&
    typeof record.initialEquity === "number" &&
    typeof record.returnRate === "number" &&
    typeof record.realizedReturnRate === "number" &&
    typeof record.tradeCount === "number" &&
    typeof record.winRate === "number"
  );
}

export function loadSavedGameResults(): SavedGameResult[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(isSavedGameResult);
  } catch (error) {
    console.warn("[game-results] failed to load saved results", error);
    return [];
  }
}

export function saveGameResult(result: SavedGameResult): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const existing = loadSavedGameResults();
    const next = [result, ...existing];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    console.warn("[game-results] failed to save result", error);
  }
}

export function clearSavedGameResults(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn("[game-results] failed to clear results", error);
  }
}

export function buildSavedGameResult(
  input: Omit<SavedGameResult, "id" | "playedAt" | "userMode">
): SavedGameResult {
  return {
    id: createResultId(),
    playedAt: new Date().toISOString(),
    userMode: "guest",
    ...input,
  };
}

export function getGameResultsSummary(results: SavedGameResult[]) {
  if (results.length === 0) {
    return {
      totalGames: 0,
      averageReturnRate: 0,
      bestReturnRate: 0,
      worstReturnRate: 0,
    };
  }

  const returnRates = results.map((result) => result.returnRate);
  const sum = returnRates.reduce((acc, value) => acc + value, 0);

  return {
    totalGames: results.length,
    averageReturnRate: sum / results.length,
    bestReturnRate: Math.max(...returnRates),
    worstReturnRate: Math.min(...returnRates),
  };
}
