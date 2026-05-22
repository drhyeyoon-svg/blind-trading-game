"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CandleChart, {
  ChartTradeMarker,
  DEFAULT_INDICATOR_OPTIONS,
  type IndicatorOptions,
} from "@/components/CandleChart";
import EquityHud from "@/components/EquityHud";
import GameHistory from "@/components/GameHistory";
import UserStatus from "@/components/UserStatus";
import {
  buildSavedGameResult,
  saveGameResult,
} from "@/data/gameResultsStorage";
import { loadCandlesFromSource } from "@/data/loadCandles";
import { loadMarketDataSourcesFromManifest } from "@/data/loadMarketManifest";
import {
  inferMarketCurrency,
  marketDataSources,
  type Currency,
  type Market,
  type MarketDataSource,
} from "@/data/marketDataSources";
import { sampleCandles, type Candle } from "@/data/sampleCandles";

const INITIAL_VISIBLE_COUNT = 100;
const INITIAL_KRW_EQUITY = 10_000_000;
const INITIAL_USD_EQUITY = 10_000;
const MAX_TURNS = 60;
const REQUIRED_BARS = INITIAL_VISIBLE_COUNT + MAX_TURNS;
const FINAL_TURN_WARNING_COUNT = 5;
const SHORT_LIQUIDATION_LOSS_RATIO = 0.8;

type LoadedMarketData = {
  candles: Candle[];
  source: MarketDataSource | null;
  isSampleFallback: boolean;
};

type PositionType = "long" | "short";

type OpenPosition = {
  type: PositionType;
  entryDate: string;
  entryPrice: number;
  entryStep: number;
  sizePercent: number;
  positionValue: number;
  cashReserved: number;
};

type TradeResult = {
  id: number;
  position: PositionType;
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  holdingDays: number;
  returnRate: number;
  equity: number;
  sizePercent: number;
  positionValue: number;
  pnl: number;
  forced?: boolean;
  shortLiquidation?: boolean;
};

type ActionLog = {
  id: number;
  date: string;
  action: "enter_long" | "enter_short" | "sell" | "cover";
  price: number;
  executionPrice?: number;
  returnRate?: number;
  equity?: number;
  sizePercent?: number;
  positionValue?: number;
  pnl?: number;
  autoLiquidation?: boolean;
  forced?: boolean;
  shortLiquidation?: boolean;
};

type RegimeFilter = "random" | "rally" | "crash" | "sideways";

type FinishReason =
  | "manual_end"
  | "max_turns"
  | "data_end"
  | "bankrupt"
  | null;

const NEW_GAME_CONFIRM_MESSAGE =
  "정말 지금 게임에서 나가시겠습니까? 현재 게임은 기록에 저장되지 않습니다.";

type BlindMode = {
  hideSymbol: boolean;
  hideDateAxis: boolean;
  hidePriceAxis: boolean;
  hideCurrentPrice: boolean;
};

const DEFAULT_BLIND_MODE: BlindMode = {
  hideSymbol: true,
  hideDateAxis: true,
  hidePriceAxis: false,
  hideCurrentPrice: false,
};

const BLIND_MODE_OPTIONS: {
  key: keyof BlindMode;
  label: string;
}[] = [
  { key: "hideSymbol", label: "종목명 숨김" },
  { key: "hideDateAxis", label: "날짜축 숨김" },
  { key: "hidePriceAxis", label: "가격축 숨김" },
  { key: "hideCurrentPrice", label: "현재 종가 숨김" },
];

type RegimeSelectionResult = {
  startIndex: number;
  appliedRegime: RegimeFilter;
  usedRegimeFallback: boolean;
};

type PlayWindowMetrics = {
  playReturn: number;
  range: number;
};

const DEFAULT_FEE_RATE = 0.0005;
const DEFAULT_SLIPPAGE_RATE = 0.0005;

const COST_RATE_OPTIONS = [
  { label: "0%", value: 0 },
  { label: "0.05%", value: 0.0005 },
  { label: "0.1%", value: 0.001 },
] as const;

const REGIME_FILTERS: RegimeFilter[] = ["random", "rally", "crash", "sideways"];

const REGIME_LABELS: Record<RegimeFilter, string> = {
  random: "랜덤",
  rally: "급등",
  crash: "급락",
  sideways: "횡보",
};

function formatCostRate(rate: number) {
  return `${(rate * 100).toFixed(2)}%`;
}

function getInitialEquity(currency: Currency): number {
  return currency === "USD" ? INITIAL_USD_EQUITY : INITIAL_KRW_EQUITY;
}

function resolveGameCurrency(
  source: MarketDataSource | null,
  isSampleFallback: boolean
): Currency {
  if (isSampleFallback || !source) {
    return "KRW";
  }

  return inferMarketCurrency(source).currency;
}

function formatMoney(value: number, currency: Currency) {
  if (currency === "USD") {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);
  }

  return `${new Intl.NumberFormat("ko-KR").format(Math.round(value))}원`;
}

function formatExchangeRate(value: number) {
  return new Intl.NumberFormat("ko-KR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

function getExchangeRateStatusText(
  rate: number,
  date: string,
  source: string,
  fallback: boolean
) {
  const formattedRate = formatExchangeRate(rate);

  if (source === "manual" || date === "수동 입력") {
    return {
      main: `USD/KRW ${formattedRate} · 수동 입력`,
      isMuted: false,
    };
  }

  if (fallback || source === "fallback") {
    return {
      main: `USD/KRW ${formattedRate} · fallback`,
      isMuted: true,
    };
  }

  if (date) {
    return {
      main: `USD/KRW ${formattedRate} · ${date} 기준`,
      isMuted: false,
    };
  }

  return {
    main: `USD/KRW ${formattedRate}`,
    isMuted: false,
  };
}

type ExchangeRateApiResponse = {
  base: string;
  target: string;
  rate: number;
  date: string;
  source: string;
  cached: boolean;
  fallback?: boolean;
  stale?: boolean;
};

function getMarketLabel(market: Market): string {
  if (market === "KR") return "한국";
  if (market === "US") return "미국";
  return "기타";
}

function getExecutionPrice(
  referencePrice: number,
  action: ActionLog["action"],
  slippageRate: number
) {
  if (action === "enter_long") {
    return referencePrice * (1 + slippageRate);
  }

  if (action === "sell" || action === "enter_short") {
    return referencePrice * (1 - slippageRate);
  }

  return referencePrice * (1 + slippageRate);
}

function calculateReturnRate(
  positionType: PositionType,
  entryExecutionPrice: number,
  exitExecutionPrice: number,
  feeRate: number
) {
  const rawReturnRate =
    positionType === "long"
      ? exitExecutionPrice / entryExecutionPrice - 1
      : (entryExecutionPrice - exitExecutionPrice) / entryExecutionPrice;

  return rawReturnRate - feeRate * 2;
}

function calculateUnrealizedReturnRate(
  positionType: PositionType,
  entryExecutionPrice: number,
  referenceClose: number,
  feeRate: number,
  slippageRate: number
) {
  const expectedExitPrice =
    positionType === "long"
      ? referenceClose * (1 - slippageRate)
      : referenceClose * (1 + slippageRate);

  const rawUnrealizedReturnRate =
    positionType === "long"
      ? expectedExitPrice / entryExecutionPrice - 1
      : (entryExecutionPrice - expectedExitPrice) / entryExecutionPrice;

  return rawUnrealizedReturnRate - feeRate * 2;
}

function getRegimeLabel(regime: RegimeFilter): string {
  return REGIME_LABELS[regime] ?? regime;
}

function pickRandomRegime(): RegimeFilter {
  return REGIME_FILTERS[Math.floor(Math.random() * REGIME_FILTERS.length)];
}

function shouldIgnoreKeyboardShortcut(event: KeyboardEvent): boolean {
  const target = event.target;

  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLButtonElement ||
    target.isContentEditable
  );
}

function shuffleSources(sources: readonly MarketDataSource[]): MarketDataSource[] {
  if (sources.length === 0) {
    return [];
  }

  const startIndex = Math.floor(Math.random() * sources.length);
  return [...sources.slice(startIndex), ...sources.slice(0, startIndex)];
}

async function loadRandomMarketData(
  sources: readonly MarketDataSource[]
): Promise<LoadedMarketData> {
  const orderedSources = shuffleSources(sources);

  for (const source of orderedSources) {
    const loadedCandles = await loadCandlesFromSource(source);

    if (loadedCandles && loadedCandles.length >= REQUIRED_BARS) {
      return {
        candles: loadedCandles,
        source,
        isSampleFallback: false,
      };
    }

    if (loadedCandles && loadedCandles.length > 0) {
      console.warn(
        `[data] excluded ${source.id}: CSV too short (${loadedCandles.length} < ${REQUIRED_BARS})`
      );
    }
  }

  return {
    candles: sampleCandles,
    source: null,
    isSampleFallback: true,
  };
}

function getRandomStartIndex(candleLength: number) {
  const maxStartIndex = Math.max(candleLength - REQUIRED_BARS, 0);

  return Math.floor(Math.random() * (maxStartIndex + 1));
}

function getPlayWindowMetrics(
  candles: Candle[],
  startIndex: number
): PlayWindowMetrics | null {
  const playStartIndex = startIndex + INITIAL_VISIBLE_COUNT - 1;
  const playEndIndex = startIndex + INITIAL_VISIBLE_COUNT + MAX_TURNS - 1;
  const startCandle = candles[playStartIndex];
  const endCandle = candles[playEndIndex];

  if (!startCandle || !endCandle || startCandle.close === 0) {
    return null;
  }

  const playReturn = endCandle.close / startCandle.close - 1;
  const playSlice = candles.slice(playStartIndex, playEndIndex + 1);
  const playHigh = Math.max(...playSlice.map((candle) => candle.high));
  const playLow = Math.min(...playSlice.map((candle) => candle.low));
  const range = (playHigh - playLow) / startCandle.close;

  return { playReturn, range };
}

function matchesRegime(metrics: PlayWindowMetrics, regime: RegimeFilter): boolean {
  if (regime === "random") {
    return true;
  }

  if (regime === "rally") {
    return metrics.playReturn >= 0.15;
  }

  if (regime === "crash") {
    return metrics.playReturn <= -0.15;
  }

  return (
    Math.abs(metrics.playReturn) <= 0.05 && metrics.range <= 0.18
  );
}

function pickRandomCandidate(candidates: number[]): number {
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function getStartIndexByRegime(
  candles: Candle[],
  regime: RegimeFilter
): RegimeSelectionResult {
  const candleLength = candles.length;
  const maxStartIndex = Math.max(candleLength - REQUIRED_BARS, 0);

  if (regime === "random") {
    return {
      startIndex: getRandomStartIndex(candleLength),
      appliedRegime: "random",
      usedRegimeFallback: false,
    };
  }

  const candidates: number[] = [];

  for (let startIdx = 0; startIdx <= maxStartIndex; startIdx += 1) {
    const metrics = getPlayWindowMetrics(candles, startIdx);

    if (metrics && matchesRegime(metrics, regime)) {
      candidates.push(startIdx);
    }
  }

  if (candidates.length === 0) {
    return {
      startIndex: getRandomStartIndex(candleLength),
      appliedRegime: "random",
      usedRegimeFallback: true,
    };
  }

  return {
    startIndex: pickRandomCandidate(candidates),
    appliedRegime: regime,
    usedRegimeFallback: false,
  };
}

function buildPositionAllocation(baseEquity: number, sizePercent: number) {
  const positionValue = baseEquity * (sizePercent / 100);
  const cashReserved = baseEquity - positionValue;

  return {
    sizePercent,
    positionValue,
    cashReserved,
  };
}

function getEndReasonLabel(reason: FinishReason): string {
  if (reason === "manual_end") {
    return "사용자 종료";
  }

  if (reason === "max_turns") {
    return `${MAX_TURNS}턴 완료`;
  }

  if (reason === "data_end") {
    return "데이터 종료";
  }

  if (reason === "bankrupt") {
    return "파산/강제청산";
  }

  return "";
}

function resetGameStateForNewRound(
  candles: Candle[],
  regime: RegimeFilter,
  initialEquity: number,
  setters: {
    setStartIndex: (value: number) => void;
    setVisibleEndIndex: (value: number) => void;
    setEquity: (value: number) => void;
    setOpenPosition: (value: OpenPosition | null) => void;
    setTrades: (value: TradeResult[]) => void;
    setActionLogs: (value: ActionLog[]) => void;
    setGameRegimeFilter: (value: RegimeFilter) => void;
    setFinishReason: (value: FinishReason) => void;
  }
) {
  const selection = getStartIndexByRegime(candles, regime);

  setters.setStartIndex(selection.startIndex);
  setters.setVisibleEndIndex(selection.startIndex + INITIAL_VISIBLE_COUNT);
  setters.setEquity(initialEquity);
  setters.setOpenPosition(null);
  setters.setTrades([]);
  setters.setActionLogs([]);
  setters.setGameRegimeFilter(regime);
  setters.setFinishReason(null);
  if (selection.usedRegimeFallback) {
    console.warn(
      "[regime] 선택한 구간 유형 후보가 부족해 랜덤 구간으로 시작했습니다."
    );
  }
}

export default function Home() {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentSource, setCurrentSource] = useState<MarketDataSource | null>(
    null
  );
  const [isSampleFallback, setIsSampleFallback] = useState(false);
  const [availableSources, setAvailableSources] =
    useState<MarketDataSource[]>(marketDataSources);

  const [startIndex, setStartIndex] = useState(0);
  const [visibleEndIndex, setVisibleEndIndex] = useState(INITIAL_VISIBLE_COUNT);

  const [equity, setEquity] = useState(INITIAL_KRW_EQUITY);
  const [openPosition, setOpenPosition] = useState<OpenPosition | null>(null);
  const [trades, setTrades] = useState<TradeResult[]>([]);
  const [actionLogs, setActionLogs] = useState<ActionLog[]>([]);

  const [gameRegimeFilter, setGameRegimeFilter] = useState<RegimeFilter>("random");
  const [finishReason, setFinishReason] = useState<FinishReason>(null);

  const [feeRate, setFeeRate] = useState(DEFAULT_FEE_RATE);
  const [slippageRate, setSlippageRate] = useState(DEFAULT_SLIPPAGE_RATE);
  const [positionSizePercent, setPositionSizePercent] = useState(100);
  const [blindMode, setBlindMode] = useState<BlindMode>(DEFAULT_BLIND_MODE);
  const [usdKrwRate, setUsdKrwRate] = useState(1350);
  const [exchangeRateDate, setExchangeRateDate] = useState("");
  const [exchangeRateSource, setExchangeRateSource] = useState("");
  const [exchangeRateFallback, setExchangeRateFallback] = useState(false);
  const [indicators, setIndicators] = useState<IndicatorOptions>(
    DEFAULT_INDICATOR_OPTIONS
  );
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const gameFinalizedRef = useRef(false);

  const canChangeTradingCosts = !openPosition;

  const toggleIndicator = (key: keyof IndicatorOptions) => {
    setIndicators((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const applyLoadedMarketData = useCallback(
    (loadedData: LoadedMarketData, regime: RegimeFilter) => {
      const currency = resolveGameCurrency(
        loadedData.source,
        loadedData.isSampleFallback
      );
      const initialEquity = getInitialEquity(currency);

      setCandles(loadedData.candles);
      setCurrentSource(loadedData.source);
      setIsSampleFallback(loadedData.isSampleFallback);
      gameFinalizedRef.current = false;
      resetGameStateForNewRound(loadedData.candles, regime, initialEquity, {
        setStartIndex,
        setVisibleEndIndex,
        setEquity,
        setOpenPosition,
        setTrades,
        setActionLogs,
        setGameRegimeFilter,
        setFinishReason,
      });
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    async function loadExchangeRate() {
      try {
        const response = await fetch("/api/exchange-rate");

        if (!response.ok) {
          throw new Error(`exchange-rate HTTP ${response.status}`);
        }

        const data = (await response.json()) as ExchangeRateApiResponse;

        if (cancelled) {
          return;
        }

        if (
          typeof data.rate === "number" &&
          Number.isFinite(data.rate) &&
          data.rate > 0
        ) {
          setUsdKrwRate(data.rate);
        }

        setExchangeRateDate(data.date || getTodayDateString());
        setExchangeRateSource(data.source || "");
        setExchangeRateFallback(Boolean(data.fallback));
      } catch (error) {
        console.warn("[exchange-rate] client fetch failed", error);

        if (!cancelled) {
          setExchangeRateDate(getTodayDateString());
          setExchangeRateSource("fallback");
          setExchangeRateFallback(true);
        }
      }
    }

    void loadExchangeRate();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialMarketData() {
      setIsLoading(true);

      const sources = await loadMarketDataSourcesFromManifest();

      if (!cancelled) {
        setAvailableSources(sources);
        console.info(`[data] ${sources.length} data source candidates available`);
      }

      const loadedData = await loadRandomMarketData(sources);

      if (!cancelled) {
        applyLoadedMarketData(loadedData, pickRandomRegime());
        setIsLoading(false);
      }
    }

    loadInitialMarketData();

    return () => {
      cancelled = true;
    };
  }, [applyLoadedMarketData]);

  const visibleCandles = candles.slice(startIndex, visibleEndIndex);
  const currentCandle = candles[visibleEndIndex - 1];

  const elapsedSteps = visibleEndIndex - (startIndex + INITIAL_VISIBLE_COUNT);
  const currentTurn = Math.min(elapsedSteps + 1, MAX_TURNS);

  const isOutOfCandles = visibleEndIndex >= candles.length;
  const isMaxTurnReached = elapsedSteps >= MAX_TURNS;
  const isFinished = finishReason !== null;

  const endReasonLabel = getEndReasonLabel(finishReason);

  const remainingTurns = MAX_TURNS - elapsedSteps;
  const showRemainingTurnsWarning =
    !isFinished && remainingTurns > 0 && remainingTurns <= FINAL_TURN_WARNING_COUNT;

  const revealedStockName = isSampleFallback
    ? "샘플 데이터"
    : currentSource?.displayName ?? "알 수 없음";

  const activeStockLabel =
    !isFinished && blindMode.hideSymbol ? "비공개" : revealedStockName;

  const positionLabel = openPosition
    ? openPosition.type.toUpperCase()
    : "없음";

  const resolvedSourceId = isSampleFallback
    ? "sample"
    : currentSource?.id ?? "unknown";

  const resolvedCsvPath = isSampleFallback
    ? "-"
    : currentSource?.csvPath ?? "-";

  const gameCurrency = useMemo(
    () => resolveGameCurrency(currentSource, isSampleFallback),
    [currentSource, isSampleFallback]
  );

  const gameMarket = useMemo((): Market => {
    if (isSampleFallback || !currentSource) {
      return "KR";
    }

    return inferMarketCurrency(currentSource).market;
  }, [currentSource, isSampleFallback]);

  const initialEquity = useMemo(
    () => getInitialEquity(gameCurrency),
    [gameCurrency]
  );

  const marketLabel = getMarketLabel(gameMarket);

  const gamePeriodLabel = useMemo(() => {
    const startCandle = candles[startIndex];
    const endCandle = candles[visibleEndIndex - 1];

    if (!startCandle || !endCandle) {
      return "";
    }

    return `${startCandle.time} ~ ${endCandle.time}`;
  }, [candles, startIndex, visibleEndIndex]);

  const playPeriodLabel = useMemo(() => {
    const playStartIndex = startIndex + INITIAL_VISIBLE_COUNT - 1;
    const playEndIndex = visibleEndIndex - 1;
    const startCandle = candles[playStartIndex];
    const endCandle = candles[playEndIndex];

    if (!startCandle || !endCandle) {
      return "";
    }

    return `${startCandle.time} ~ ${endCandle.time}`;
  }, [candles, startIndex, visibleEndIndex]);

  const actualPlayReturn = useMemo(() => {
    const playStartIndex = startIndex + INITIAL_VISIBLE_COUNT - 1;
    const playEndIndex = visibleEndIndex - 1;
    const startCandle = candles[playStartIndex];
    const endCandle = candles[playEndIndex];

    if (!startCandle || !endCandle || startCandle.close === 0) {
      return null;
    }

    return endCandle.close / startCandle.close - 1;
  }, [candles, startIndex, visibleEndIndex]);

  const chartMarkers: ChartTradeMarker[] = actionLogs
    .map((log) => ({
      date: log.date,
      action: log.action,
    }))
    .reverse();

  const unrealizedReturnRate = useMemo(() => {
    if (!openPosition || !currentCandle) return 0;

    return calculateUnrealizedReturnRate(
      openPosition.type,
      openPosition.entryPrice,
      currentCandle.close,
      feeRate,
      slippageRate
    );
  }, [openPosition, currentCandle, feeRate, slippageRate]);

  const unrealizedPnl = useMemo(() => {
    if (!openPosition) return 0;

    return openPosition.positionValue * unrealizedReturnRate;
  }, [openPosition, unrealizedReturnRate]);

  const markToMarketEquity = useMemo(() => {
    if (!openPosition) return equity;

    return (
      openPosition.cashReserved + openPosition.positionValue + unrealizedPnl
    );
  }, [equity, openPosition, unrealizedPnl]);

  const displayRealizedEquity = openPosition
    ? openPosition.cashReserved
    : equity;

  const realizedReturnRate = useMemo(() => {
    return (equity / initialEquity - 1) * 100;
  }, [equity, initialEquity]);

  const markToMarketReturnRate = useMemo(() => {
    return (markToMarketEquity / initialEquity - 1) * 100;
  }, [markToMarketEquity, initialEquity]);

  const finalEquity = markToMarketEquity;
  const profitAmount = finalEquity - initialEquity;
  const krwFinalEquity =
    gameCurrency === "USD" ? finalEquity * usdKrwRate : finalEquity;
  const krwProfitAmount =
    gameCurrency === "USD" ? profitAmount * usdKrwRate : profitAmount;

  const exchangeRateStatus = getExchangeRateStatusText(
    usdKrwRate,
    exchangeRateDate,
    exchangeRateSource,
    exchangeRateFallback
  );

  const exchangeRateDateLabel =
    exchangeRateSource === "manual" || exchangeRateDate === "수동 입력"
      ? "수동 입력"
      : exchangeRateDate || getTodayDateString();

  const resultStats = useMemo(() => {
    const winTrades = trades.filter((trade) => trade.returnRate > 0);
    const loseTrades = trades.filter((trade) => trade.returnRate < 0);

    const winRate = trades.length > 0 ? (winTrades.length / trades.length) * 100 : 0;

    const averageReturn =
      trades.length > 0
        ? (trades.reduce((sum, trade) => sum + trade.returnRate, 0) /
            trades.length) *
          100
        : 0;

    const bestTrade =
      trades.length > 0
        ? trades.reduce((best, trade) =>
            trade.returnRate > best.returnRate ? trade : best
          )
        : null;

    const worstTrade =
      trades.length > 0
        ? trades.reduce((worst, trade) =>
            trade.returnRate < worst.returnRate ? trade : worst
          )
        : null;

    return {
      tradeCount: trades.length,
      winCount: winTrades.length,
      loseCount: loseTrades.length,
      winRate,
      averageReturn,
      bestTrade,
      worstTrade,
    };
  }, [trades]);

  const formatPercent = (value: number) => {
    return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
  };

  const rateColorClass = (value: number) => {
    if (value > 0) return "text-emerald-600";
    if (value < 0) return "text-red-600";
    return "text-slate-900";
  };

  const shortLiquidationBuffer = useMemo(() => {
    if (!openPosition || openPosition.type !== "short") {
      return null;
    }

    const liquidationLossAmount =
      openPosition.positionValue * SHORT_LIQUIDATION_LOSS_RATIO;
    const currentLossAmount = Math.max(-unrealizedPnl, 0);

    if (liquidationLossAmount <= 0) {
      return 100;
    }

    return (
      ((liquidationLossAmount - currentLossAmount) / liquidationLossAmount) *
      100
    );
  }, [openPosition, unrealizedPnl]);

  const addActionLog = useCallback((log: Omit<ActionLog, "id">) => {
    setActionLogs((prev) => [
      {
        id: prev.length + 1,
        ...log,
      },
      ...prev,
    ]);
  }, []);

  const openNewPosition = useCallback(
    (type: PositionType, baseEquity: number) => {
      if (!currentCandle) return;

      const referencePrice = currentCandle.close;
      const entryAction = type === "long" ? "enter_long" : "enter_short";
      const executionPrice = getExecutionPrice(
        referencePrice,
        entryAction,
        slippageRate
      );
      const allocation = buildPositionAllocation(
        baseEquity,
        positionSizePercent
      );

      setOpenPosition({
        type,
        entryDate: currentCandle.time,
        entryPrice: executionPrice,
        entryStep: elapsedSteps,
        sizePercent: allocation.sizePercent,
        positionValue: allocation.positionValue,
        cashReserved: allocation.cashReserved,
      });

      addActionLog({
        date: currentCandle.time,
        action: entryAction,
        price: referencePrice,
        executionPrice,
        sizePercent: allocation.sizePercent,
        positionValue: allocation.positionValue,
      });
    },
    [
      currentCandle,
      slippageRate,
      positionSizePercent,
      elapsedSteps,
      addActionLog,
    ]
  );

  const closePosition = useCallback(
    (options?: {
      autoLiquidation?: boolean;
      forced?: boolean;
      shortLiquidation?: boolean;
    }) => {
      if (!openPosition || !currentCandle) return null;

      const referencePrice = currentCandle.close;
      const exitAction = openPosition.type === "long" ? "sell" : "cover";
      const exitExecutionPrice = getExecutionPrice(
        referencePrice,
        exitAction,
        slippageRate
      );

      const returnRate = calculateReturnRate(
        openPosition.type,
        openPosition.entryPrice,
        exitExecutionPrice,
        feeRate
      );

      const pnl = openPosition.positionValue * returnRate;
      const nextEquity =
        openPosition.cashReserved + openPosition.positionValue + pnl;
      const settledEquity = Math.max(0, nextEquity);

      const result: TradeResult = {
        id: trades.length + 1,
        position: openPosition.type,
        entryDate: openPosition.entryDate,
        exitDate: currentCandle.time,
        entryPrice: openPosition.entryPrice,
        exitPrice: exitExecutionPrice,
        holdingDays: elapsedSteps - openPosition.entryStep,
        returnRate,
        equity: settledEquity,
        sizePercent: openPosition.sizePercent,
        positionValue: openPosition.positionValue,
        pnl,
        forced: options?.forced,
        shortLiquidation: options?.shortLiquidation,
      };

      setTrades((prev) => [result, ...prev]);
      setEquity(settledEquity);
      setOpenPosition(null);

      addActionLog({
        date: currentCandle.time,
        action: exitAction,
        price: referencePrice,
        executionPrice: exitExecutionPrice,
        returnRate,
        equity: settledEquity,
        sizePercent: openPosition.sizePercent,
        positionValue: openPosition.positionValue,
        pnl,
        autoLiquidation: options?.autoLiquidation,
        forced: options?.forced,
        shortLiquidation: options?.shortLiquidation,
      });

      if (nextEquity <= 0) {
        setFinishReason((current) => current ?? "bankrupt");
      }

      return {
        closedPositionType: openPosition.type,
        nextEquity: settledEquity,
      };
    },
    [
      openPosition,
      currentCandle,
      slippageRate,
      feeRate,
      trades.length,
      elapsedSteps,
      addActionLog,
    ]
  );

  const handleEnterLong = useCallback(() => {
    if (isFinished || openPosition || !currentCandle) return;

    openNewPosition("long", equity);
  }, [isFinished, openPosition, currentCandle, openNewPosition, equity]);

  const handleEnterShort = useCallback(() => {
    if (isFinished || openPosition || !currentCandle) return;

    openNewPosition("short", equity);
  }, [isFinished, openPosition, currentCandle, openNewPosition, equity]);

  const handleClosePosition = useCallback(() => {
    if (isFinished || !openPosition) return;
    closePosition();
  }, [isFinished, openPosition, closePosition]);

  const handleCloseAndReverse = useCallback(() => {
    if (isFinished || !openPosition || !currentCandle) return;

    const previousPositionType = openPosition.type;
    const closeResult = closePosition();

    if (!closeResult) return;

    if (previousPositionType === "long") {
      openNewPosition("short", closeResult.nextEquity);
      return;
    }

    openNewPosition("long", closeResult.nextEquity);
  }, [
    isFinished,
    openPosition,
    currentCandle,
    closePosition,
    openNewPosition,
  ]);

  const handleNextDay = useCallback(() => {
    if (isFinished) return;
    if (visibleEndIndex >= candles.length) return;

    setVisibleEndIndex((prev) => prev + 1);
  }, [isFinished, visibleEndIndex, candles.length]);

  const handleEndGame = useCallback(() => {
    if (isFinished) return;

    if (openPosition) {
      closePosition({ autoLiquidation: true });
    }

    setFinishReason("manual_end");
  }, [isFinished, openPosition, closePosition]);

  const startNewGameRound = useCallback(async () => {
    setIsLoading(true);

    const loadedData = await loadRandomMarketData(availableSources);
    applyLoadedMarketData(loadedData, pickRandomRegime());
    setIsLoading(false);
  }, [applyLoadedMarketData, availableSources]);

  const handleNewGame = useCallback(() => {
    if (!window.confirm(NEW_GAME_CONFIRM_MESSAGE)) {
      return;
    }

    void startNewGameRound();
  }, [startNewGameRound]);

  const recentActionLogs = actionLogs.slice(0, 3);

  useEffect(() => {
    if (finishReason !== null) {
      return;
    }

    if (isMaxTurnReached) {
      setFinishReason("max_turns");
      return;
    }

    if (isOutOfCandles && elapsedSteps > 0) {
      setFinishReason("data_end");
    }
  }, [finishReason, isMaxTurnReached, isOutOfCandles, elapsedSteps]);

  useEffect(() => {
    if (
      finishReason !== "manual_end" &&
      finishReason !== "max_turns" &&
      finishReason !== "data_end" &&
      finishReason !== "bankrupt"
    ) {
      return;
    }

    if (gameFinalizedRef.current) {
      return;
    }

    if (openPosition) {
      if (finishReason === "max_turns") {
        closePosition({ forced: true });
      } else {
        closePosition({ autoLiquidation: true });
      }
      return;
    }

    gameFinalizedRef.current = true;

    const playStartIndex = startIndex + INITIAL_VISIBLE_COUNT - 1;
    const playEndIndex = visibleEndIndex - 1;
    const startCandle = candles[playStartIndex];
    const endCandle = candles[playEndIndex];

    const bestTradeReturn =
      resultStats.bestTrade !== null
        ? resultStats.bestTrade.returnRate * 100
        : undefined;
    const worstTradeReturn =
      resultStats.worstTrade !== null
        ? resultStats.worstTrade.returnRate * 100
        : undefined;

    saveGameResult(
      buildSavedGameResult({
        symbolName: revealedStockName,
        sourceId: isSampleFallback ? undefined : resolvedSourceId,
        market: gameMarket,
        currency: gameCurrency,
        startDate: startCandle?.time ?? "",
        endDate: endCandle?.time ?? "",
        regimeLabel: getRegimeLabel(gameRegimeFilter),
        finalEquity: markToMarketEquity,
        initialEquity,
        returnRate: markToMarketReturnRate,
        realizedReturnRate,
        tradeCount: resultStats.tradeCount,
        winRate: resultStats.winRate,
        bestTradeReturn,
        worstTradeReturn,
      })
    );

    setHistoryRefreshKey((prev) => prev + 1);
  }, [
    finishReason,
    openPosition,
    closePosition,
    startIndex,
    visibleEndIndex,
    candles,
    revealedStockName,
    isSampleFallback,
    resolvedSourceId,
    gameMarket,
    gameCurrency,
    gameRegimeFilter,
    markToMarketEquity,
    initialEquity,
    markToMarketReturnRate,
    realizedReturnRate,
    resultStats,
  ]);

  useEffect(() => {
    if (isFinished || !openPosition || openPosition.type !== "short") {
      return;
    }

    if (!currentCandle) {
      return;
    }

    const liquidationThreshold =
      -openPosition.positionValue * SHORT_LIQUIDATION_LOSS_RATIO;

    if (unrealizedPnl <= liquidationThreshold) {
      closePosition({ forced: true, shortLiquidation: true });
    }
  }, [
    isFinished,
    openPosition,
    currentCandle,
    unrealizedPnl,
    closePosition,
  ]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isLoading || shouldIgnoreKeyboardShortcut(event)) {
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const key = event.key.toLowerCase();

      if (key === "r") {
        event.preventDefault();
        handleNewGame();
        return;
      }

      if (isFinished) {
        return;
      }

      if (key === " ") {
        event.preventDefault();
        handleNextDay();
        return;
      }

      if (key === "e") {
        event.preventDefault();
        handleEndGame();
        return;
      }

      if (!openPosition) {
        if (key === "a") {
          event.preventDefault();
          handleEnterLong();
        } else if (key === "s") {
          event.preventDefault();
          handleEnterShort();
        }
        return;
      }

      if (key === "d") {
        event.preventDefault();
        handleClosePosition();
      } else if (key === "f") {
        event.preventDefault();
        handleCloseAndReverse();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    isLoading,
    isFinished,
    openPosition,
    handleEnterLong,
    handleEnterShort,
    handleClosePosition,
    handleCloseAndReverse,
    handleNextDay,
    handleEndGame,
    handleNewGame,
  ]);

  const getActionLabel = (
    action: ActionLog["action"],
    autoLiquidation?: boolean,
    forced?: boolean,
    shortLiquidation?: boolean
  ) => {
    if (action === "enter_long") return "LONG 진입";
    if (action === "enter_short") return "SHORT 진입";
    if (action === "sell") {
      if (forced) return "SELL 청산 (강제)";
      if (autoLiquidation) return "SELL 자동청산";
      return "SELL 청산";
    }
    if (shortLiquidation) return "COVER 청산 (강제청산)";
    if (forced) return "COVER 청산 (강제)";
    if (autoLiquidation) return "COVER 자동청산";
    return "COVER 청산";
  };

  const getActionColorClass = (action: ActionLog["action"]) => {
    if (action === "enter_long" || action === "sell") {
      return "text-emerald-600";
    }

    return "text-red-600";
  };

  if (isLoading) {
    return (
      <main className="min-h-screen bg-slate-100 p-6">
        <div className="mx-auto flex min-h-[50vh] w-full max-w-[1600px] items-center justify-center">
          <p className="text-lg text-slate-600">차트 데이터를 불러오는 중...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto w-full max-w-[1600px] space-y-4">
        <header className="mb-2 flex items-start justify-between gap-4">
          <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">
            Blind Trading Game
          </h1>
          <UserStatus />
        </header>

        <section className="rounded-xl bg-white p-3 shadow-sm md:p-4">
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">종목</p>
              <p className="text-sm font-semibold text-slate-900">
                {activeStockLabel}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">시장</p>
              <p className="text-sm font-semibold text-slate-900">
                {marketLabel}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">통화</p>
              <p className="text-sm font-semibold text-slate-900">
                {gameCurrency}
              </p>
            </div>
            {gameCurrency === "USD" && (
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <p className="text-xs text-slate-500">USD/KRW</p>
                <p
                  className={`text-sm font-semibold ${
                    exchangeRateStatus.isMuted
                      ? "text-slate-500"
                      : "text-slate-900"
                  }`}
                >
                  {exchangeRateStatus.main}
                </p>
              </div>
            )}
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">턴</p>
              <p className="text-sm font-semibold text-slate-900">
                {currentTurn} / {MAX_TURNS}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">포지션</p>
              <p className="text-sm font-semibold uppercase text-slate-900">
                {positionLabel}
              </p>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">보조지표</span>
            <button
              type="button"
              onClick={() => toggleIndicator("showRSI")}
              className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
                indicators.showRSI
                  ? "border-violet-600 bg-violet-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              RSI
            </button>
            <button
              type="button"
              onClick={() => toggleIndicator("showBollinger")}
              className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
                indicators.showBollinger
                  ? "border-purple-600 bg-purple-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Bollinger
            </button>
            <button
              type="button"
              onClick={() => toggleIndicator("showMACD")}
              className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
                indicators.showMACD
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              MACD
            </button>
          </div>

          <div className="mb-2 flex justify-end">
            <EquityHud
              realizedEquity={displayRealizedEquity}
              markToMarketEquity={markToMarketEquity}
              markToMarketReturnRate={markToMarketReturnRate}
              unrealizedReturnRate={
                openPosition ? unrealizedReturnRate : null
              }
              unrealizedPnl={openPosition ? unrealizedPnl : null}
              positionSizePercent={
                openPosition ? openPosition.sizePercent : positionSizePercent
              }
              positionValue={
                openPosition
                  ? openPosition.positionValue
                  : equity * (positionSizePercent / 100)
              }
              currency={gameCurrency}
            />
          </div>

          <CandleChart
            data={visibleCandles}
            markers={chartMarkers}
            hideDateAxis={blindMode.hideDateAxis}
            hidePriceAxis={blindMode.hidePriceAxis}
            indicators={indicators}
          />

          {showRemainingTurnsWarning && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {remainingTurns}턴 남았습니다. (마지막턴에 강제청산됩니다.)
            </div>
          )}

          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label
                htmlFor="position-size"
                className="text-sm font-medium text-slate-700"
              >
                포지션 비중
              </label>
              <input
                id="position-size"
                type="range"
                min={10}
                max={100}
                step={5}
                value={positionSizePercent}
                disabled={openPosition !== null || isFinished}
                onChange={(event) =>
                  setPositionSizePercent(Number(event.target.value))
                }
                className="h-2 w-40 max-w-full cursor-pointer accent-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="text-sm font-semibold text-slate-900">
                {positionSizePercent}%
              </span>
            </div>
            {openPosition?.type === "short" && shortLiquidationBuffer !== null ? (
              <p
                className={`mt-2 text-xs font-medium ${
                  shortLiquidationBuffer < 30
                    ? "text-red-600"
                    : shortLiquidationBuffer < 50
                      ? "text-amber-600"
                      : "text-slate-600"
                }`}
              >
                숏 강제청산까지 여유: {shortLiquidationBuffer.toFixed(1)}%
              </p>
            ) : !openPosition ? (
              <p className="mt-2 text-xs text-slate-500">
                숏 강제청산 손실 한도: 포지션 금액의 80%
              </p>
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            {!openPosition ? (
              <>
                <button
                  onClick={handleEnterLong}
                  disabled={isFinished}
                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-5 py-3 text-base font-semibold text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Long 진입
                </button>
                <button
                  onClick={handleEnterShort}
                  disabled={isFinished}
                  className="rounded-lg border border-red-300 bg-red-50 px-5 py-3 text-base font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Short 진입
                </button>
              </>
            ) : openPosition.type === "long" ? (
              <>
                <button
                  onClick={handleClosePosition}
                  disabled={isFinished}
                  className="rounded-lg bg-emerald-600 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Sell 청산
                </button>
                <button
                  onClick={handleCloseAndReverse}
                  disabled={isFinished}
                  className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Sell 후 Short 진입
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={handleClosePosition}
                  disabled={isFinished}
                  className="rounded-lg bg-red-600 px-5 py-3 text-base font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cover 청산
                </button>
                <button
                  onClick={handleCloseAndReverse}
                  disabled={isFinished}
                  className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cover 후 Long 진입
                </button>
              </>
            )}
            <button
              onClick={handleNextDay}
              disabled={isFinished}
              className="rounded-lg bg-slate-900 px-5 py-3 text-base font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              다음 날
            </button>
            <button
              onClick={handleEndGame}
              disabled={isFinished}
              className="rounded-lg border border-amber-300 bg-amber-50 px-5 py-3 text-base font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              게임 종료
            </button>
            <button
              onClick={handleNewGame}
              className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-base font-semibold text-slate-700 hover:bg-slate-50"
            >
              새 게임
            </button>
          </div>

          <p className="mt-2 text-xs text-slate-400">
            단축키: A Long / S Short / D 청산 / F 전환 / Space 다음 날 / E 종료
            / R 새 게임
          </p>

          {recentActionLogs.length > 0 && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="mb-1 text-xs font-medium text-slate-500">
                최근 액션
              </p>
              <ul className="space-y-1 text-xs text-slate-600">
                {recentActionLogs.map((log) => (
                  <li key={log.id}>
                    <span
                      className={`font-semibold ${getActionColorClass(log.action)}`}
                    >
                      {getActionLabel(
                        log.action,
                        log.autoLiquidation,
                        log.forced,
                        log.shortLiquidation
                      )}
                    </span>{" "}
                    · {log.date}
                    {log.sizePercent !== undefined &&
                      log.positionValue !== undefined && (
                        <>
                          {" "}
                          · {log.sizePercent}% ·{" "}
                          {formatMoney(log.positionValue, gameCurrency)}
                        </>
                      )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">
              고급 설정
            </summary>
            <div className="mt-3 space-y-4 border-t border-slate-200 pt-3">
              <div>
                <label
                  htmlFor="usd-krw-rate"
                  className="mb-2 block text-xs text-slate-500"
                >
                  USD/KRW 환율
                </label>
                <input
                  id="usd-krw-rate"
                  type="number"
                  min="0"
                  step="1"
                  value={usdKrwRate}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value) && value > 0) {
                      setUsdKrwRate(value);
                      setExchangeRateSource("manual");
                      setExchangeRateDate("수동 입력");
                      setExchangeRateFallback(false);
                    }
                  }}
                  className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>
              <div>
                <p className="mb-2 text-xs text-slate-500">수수료</p>
                <div className="flex flex-wrap gap-2">
                  {COST_RATE_OPTIONS.map((option) => (
                    <button
                      key={`fee-${option.label}`}
                      type="button"
                      disabled={!canChangeTradingCosts}
                      onClick={() => setFeeRate(option.value)}
                      className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        feeRate === option.value
                          ? "border-slate-700 bg-slate-700 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs text-slate-500">슬리피지</p>
                <div className="flex flex-wrap gap-2">
                  {COST_RATE_OPTIONS.map((option) => (
                    <button
                      key={`slippage-${option.label}`}
                      type="button"
                      disabled={!canChangeTradingCosts}
                      onClick={() => setSlippageRate(option.value)}
                      className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        slippageRate === option.value
                          ? "border-slate-700 bg-slate-700 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs text-slate-500">블라인드 설정</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {BLIND_MODE_OPTIONS.map((option) => (
                    <label
                      key={option.key}
                      className="flex cursor-pointer items-center gap-2 text-sm text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={blindMode[option.key]}
                        onChange={() =>
                          setBlindMode((prev) => ({
                            ...prev,
                            [option.key]: !prev[option.key],
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-slate-700 focus:ring-slate-400"
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </details>

          {isFinished && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <h2 className="text-lg font-bold text-slate-900">게임 결과</h2>

              <div className="mt-3 space-y-3 text-sm text-slate-700">
                <div>
                  <p>
                    <span className="font-medium text-slate-900">정답 종목:</span>{" "}
                    {revealedStockName}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    데이터 소스 ID: {resolvedSourceId} · CSV 경로:{" "}
                    {resolvedCsvPath} · 전체 캔들 수: {candles.length}
                  </p>
                </div>

                {playPeriodLabel && (
                  <p>
                    <span className="font-medium text-slate-900">
                      플레이 구간:
                    </span>{" "}
                    {playPeriodLabel}
                  </p>
                )}

                <p>
                  <span className="font-medium text-slate-900">구간 유형:</span>{" "}
                  {getRegimeLabel(gameRegimeFilter)}
                </p>

                {actualPlayReturn !== null && (
                  <p>
                    <span className="font-medium text-slate-900">
                      실제 {MAX_TURNS}턴 구간 수익률:
                    </span>{" "}
                    <span className={rateColorClass(actualPlayReturn * 100)}>
                      {formatPercent(actualPlayReturn * 100)}
                    </span>
                  </p>
                )}

                <p>
                  <span className="font-medium text-slate-900">종료 사유:</span>{" "}
                  {endReasonLabel}
                </p>
              </div>

              {openPosition && (
                <p className="mt-3 text-sm font-medium text-amber-700">
                  아직 청산하지 않은 포지션이 있습니다. 평가 자산은 미실현
                  손익을 포함합니다.
                </p>
              )}

              <div className="mt-4">
                <h3 className="text-sm font-bold text-slate-900">내 매매 성적</h3>
                <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">최종 실현 자산</p>
                    <p className="text-lg font-semibold text-slate-900">
                      {formatMoney(equity, gameCurrency)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">최종 평가 자산</p>
                    <p className="text-lg font-semibold text-slate-900">
                      {formatMoney(finalEquity, gameCurrency)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">최종 수익률</p>
                    <p
                      className={`text-lg font-semibold ${rateColorClass(markToMarketReturnRate)}`}
                    >
                      {formatPercent(markToMarketReturnRate)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">수익금</p>
                    <p
                      className={`text-lg font-semibold ${rateColorClass(profitAmount / initialEquity * 100)}`}
                    >
                      {formatMoney(profitAmount, gameCurrency)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">청산 거래 수</p>
                    <p className="text-lg font-semibold text-slate-900">
                      {resultStats.tradeCount}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">승률</p>
                    <p className="text-lg font-semibold text-slate-900">
                      {resultStats.winRate.toFixed(1)}%
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">평균 실현 수익률</p>
                    <p
                      className={`text-lg font-semibold ${rateColorClass(resultStats.averageReturn)}`}
                    >
                      {formatPercent(resultStats.averageReturn)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">최고 수익 거래</p>
                    <p
                      className={`text-lg font-semibold ${
                        resultStats.bestTrade
                          ? rateColorClass(resultStats.bestTrade.returnRate * 100)
                          : "text-slate-900"
                      }`}
                    >
                      {resultStats.bestTrade
                        ? formatPercent(resultStats.bestTrade.returnRate * 100)
                        : "-"}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/70 px-3 py-2">
                    <p className="text-xs text-slate-500">최대 손실 거래</p>
                    <p
                      className={`text-lg font-semibold ${
                        resultStats.worstTrade
                          ? rateColorClass(resultStats.worstTrade.returnRate * 100)
                          : "text-slate-900"
                      }`}
                    >
                      {resultStats.worstTrade
                        ? formatPercent(resultStats.worstTrade.returnRate * 100)
                        : "-"}
                    </p>
                  </div>
                </div>

                {gameCurrency === "USD" && (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-white/70 p-3">
                    <h4 className="text-sm font-bold text-slate-900">
                      원화 환산 (최종 평가 자산 기준)
                    </h4>
                    <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3">
                      <div>
                        <p className="text-xs text-slate-500">초기 USD 자산</p>
                        <p className="text-sm font-semibold text-slate-900">
                          {formatMoney(initialEquity, "USD")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">최종 USD 자산</p>
                        <p className="text-sm font-semibold text-slate-900">
                          {formatMoney(finalEquity, "USD")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">USD 수익금</p>
                        <p
                          className={`text-sm font-semibold ${rateColorClass(profitAmount / initialEquity * 100)}`}
                        >
                          {formatMoney(profitAmount, "USD")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">
                          적용 USD/KRW 환율
                        </p>
                        <p className="text-sm font-semibold text-slate-900">
                          {formatExchangeRate(usdKrwRate)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">환율 기준일</p>
                        <p className="text-sm font-semibold text-slate-900">
                          {exchangeRateDateLabel}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">환율 출처</p>
                        <p className="text-sm font-semibold text-slate-900">
                          {exchangeRateSource || "-"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">
                          원화 환산 최종 자산
                        </p>
                        <p className="text-sm font-semibold text-slate-900">
                          {formatMoney(krwFinalEquity, "KRW")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">
                          원화 환산 수익금
                        </p>
                        <p
                          className={`text-sm font-semibold ${rateColorClass(profitAmount / initialEquity * 100)}`}
                        >
                          {formatMoney(krwProfitAmount, "KRW")}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <details className="mt-3 text-xs text-slate-500">
                <summary className="cursor-pointer font-medium text-slate-600">
                  디버그 정보
                </summary>
                <div className="mt-2 space-y-0.5">
                  {gamePeriodLabel && <p>표시 구간: {gamePeriodLabel}</p>}
                  <p>수수료: {formatCostRate(feeRate)}</p>
                  <p>슬리피지: {formatCostRate(slippageRate)}</p>
                </div>
              </details>
            </div>
          )}
        </section>

        <details className="rounded-xl bg-white p-4 shadow-sm">
          <summary className="cursor-pointer text-base font-bold text-slate-900">
            매매 액션 로그 ({actionLogs.length})
          </summary>

          <div className="mt-3">
            {actionLogs.length === 0 ? (
              <p className="text-sm text-slate-500">
                아직 진입/청산 기록이 없습니다.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-slate-500">
                      <th className="py-2">#</th>
                      <th className="py-2">날짜</th>
                      <th className="py-2">액션</th>
                      <th className="py-2 text-right">비중</th>
                      <th className="py-2 text-right">포지션 금액</th>
                      <th className="py-2 text-right">기준가</th>
                      <th className="py-2 text-right">체결가</th>
                      <th className="py-2 text-right">수익률</th>
                      <th className="py-2 text-right">손익 금액</th>
                      <th className="py-2 text-right">실현 자산</th>
                    </tr>
                  </thead>

                  <tbody>
                    {actionLogs.map((log) => (
                      <tr key={log.id} className="border-b">
                        <td className="py-2">{log.id}</td>
                        <td className="py-2">{log.date}</td>
                        <td
                          className={`py-2 font-semibold ${getActionColorClass(log.action)}`}
                        >
                          {getActionLabel(
                            log.action,
                            log.autoLiquidation,
                            log.forced,
                            log.shortLiquidation
                          )}
                        </td>
                        <td className="py-2 text-right">
                          {log.sizePercent === undefined
                            ? "-"
                            : `${log.sizePercent}%`}
                        </td>
                        <td className="py-2 text-right">
                          {log.positionValue === undefined
                            ? "-"
                            : formatMoney(log.positionValue, gameCurrency)}
                        </td>
                        <td className="py-2 text-right">
                          {log.price.toFixed(2)}
                        </td>
                        <td className="py-2 text-right">
                          {log.executionPrice === undefined
                            ? "-"
                            : log.executionPrice.toFixed(2)}
                        </td>
                        <td
                          className={`py-2 text-right font-semibold ${
                            log.returnRate === undefined
                              ? "text-slate-500"
                              : rateColorClass(log.returnRate * 100)
                          }`}
                        >
                          {log.returnRate === undefined
                            ? "-"
                            : formatPercent(log.returnRate * 100)}
                        </td>
                        <td
                          className={`py-2 text-right ${
                            log.pnl === undefined
                              ? "text-slate-500"
                              : rateColorClass(log.pnl)
                          }`}
                        >
                          {log.pnl === undefined
                            ? "-"
                            : formatMoney(log.pnl, gameCurrency)}
                        </td>
                        <td className="py-2 text-right">
                          {log.equity === undefined
                            ? "-"
                            : formatMoney(log.equity, gameCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </details>

        <details className="rounded-xl bg-white p-4 shadow-sm">
          <summary className="cursor-pointer text-base font-bold text-slate-900">
            청산 거래 기록 ({trades.length})
          </summary>

          <div className="mt-3">
            {trades.length === 0 ? (
              <p className="text-sm text-slate-500">
                아직 청산된 거래가 없습니다.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1180px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-slate-500">
                      <th className="py-2">#</th>
                      <th className="py-2">포지션</th>
                      <th className="py-2">기간</th>
                      <th className="py-2 text-right">보유일</th>
                      <th className="py-2 text-right">비중</th>
                      <th className="py-2 text-right">포지션 금액</th>
                      <th className="py-2 text-right">진입가</th>
                      <th className="py-2 text-right">청산가</th>
                      <th className="py-2 text-right">실현 수익률</th>
                      <th className="py-2 text-right">손익 금액</th>
                      <th className="py-2 text-right">실현 자산</th>
                      <th className="py-2">강제청산</th>
                    </tr>
                  </thead>

                  <tbody>
                    {trades.map((trade) => (
                      <tr key={trade.id} className="border-b">
                        <td className="py-2">{trade.id}</td>
                        <td className="py-2 uppercase">{trade.position}</td>
                        <td className="py-2">
                          {trade.entryDate} → {trade.exitDate}
                        </td>
                        <td className="py-2 text-right">
                          {trade.holdingDays}
                        </td>
                        <td className="py-2 text-right">{trade.sizePercent}%</td>
                        <td className="py-2 text-right">
                          {formatMoney(trade.positionValue, gameCurrency)}
                        </td>
                        <td className="py-2 text-right">
                          {trade.entryPrice.toFixed(2)}
                        </td>
                        <td className="py-2 text-right">
                          {trade.exitPrice.toFixed(2)}
                        </td>
                        <td
                          className={`py-2 text-right font-semibold ${rateColorClass(trade.returnRate * 100)}`}
                        >
                          {formatPercent(trade.returnRate * 100)}
                        </td>
                        <td
                          className={`py-2 text-right font-semibold ${rateColorClass(trade.pnl)}`}
                        >
                          {formatMoney(trade.pnl, gameCurrency)}
                        </td>
                        <td className="py-2 text-right">
                          {formatMoney(trade.equity, gameCurrency)}
                        </td>
                        <td className="py-2">
                          {trade.shortLiquidation
                            ? "숏 강제청산"
                            : trade.forced
                              ? "강제"
                              : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </details>

        <GameHistory refreshKey={historyRefreshKey} />
      </div>
    </main>
  );
}