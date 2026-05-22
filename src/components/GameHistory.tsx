"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  clearSavedGameResults,
  getGameResultsSummary,
  loadSavedGameResults,
  type SavedGameResult,
} from "@/data/gameResultsStorage";

type GameHistoryProps = {
  refreshKey: number;
};

function formatPercent(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function formatPlayedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getMarketLabel(market?: SavedGameResult["market"]) {
  if (market === "KR") return "한국";
  if (market === "US") return "미국";
  if (market === "OTHER") return "기타";
  return "-";
}

export default function GameHistory({ refreshKey }: GameHistoryProps) {
  const [results, setResults] = useState<SavedGameResult[]>([]);

  const reloadResults = useCallback(() => {
    setResults(loadSavedGameResults());
  }, []);

  useEffect(() => {
    reloadResults();
  }, [refreshKey, reloadResults]);

  const summary = useMemo(() => getGameResultsSummary(results), [results]);
  const recentResults = useMemo(() => results.slice(0, 10), [results]);

  const handleClear = () => {
    if (!window.confirm("저장된 플레이 기록을 모두 삭제할까요?")) {
      return;
    }

    clearSavedGameResults();
    reloadResults();
  };

  return (
    <details className="rounded-xl bg-white p-4 shadow-sm">
      <summary className="cursor-pointer text-base font-bold text-slate-900">
        내 기록 ({summary.totalGames})
      </summary>

      <div className="mt-4 space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">총 게임 수</p>
            <p className="text-lg font-semibold text-slate-900">
              {summary.totalGames}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">평균 수익률</p>
            <p className="text-lg font-semibold text-slate-900">
              {formatPercent(summary.averageReturnRate)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">최고 수익률</p>
            <p className="text-lg font-semibold text-emerald-600">
              {formatPercent(summary.bestReturnRate)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">최저 수익률</p>
            <p className="text-lg font-semibold text-red-600">
              {formatPercent(summary.worstReturnRate)}
            </p>
          </div>
        </div>

        {recentResults.length === 0 ? (
          <p className="text-sm text-slate-500">
            아직 저장된 플레이 기록이 없습니다.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b text-left text-slate-500">
                  <th className="py-2">날짜</th>
                  <th className="py-2">종목</th>
                  <th className="py-2">시장</th>
                  <th className="py-2">구간</th>
                  <th className="py-2 text-right">수익률</th>
                  <th className="py-2 text-right">거래 수</th>
                  <th className="py-2 text-right">승률</th>
                </tr>
              </thead>
              <tbody>
                {recentResults.map((result) => (
                  <tr key={result.id} className="border-b">
                    <td className="py-2">{formatPlayedAt(result.playedAt)}</td>
                    <td className="py-2">{result.symbolName}</td>
                    <td className="py-2">{getMarketLabel(result.market)}</td>
                    <td className="py-2">
                      {result.startDate} ~ {result.endDate}
                    </td>
                    <td
                      className={`py-2 text-right font-semibold ${
                        result.returnRate >= 0
                          ? "text-emerald-600"
                          : "text-red-600"
                      }`}
                    >
                      {formatPercent(result.returnRate)}
                    </td>
                    <td className="py-2 text-right">{result.tradeCount}</td>
                    <td className="py-2 text-right">
                      {result.winRate.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <button
          type="button"
          onClick={handleClear}
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"
        >
          기록 초기화
        </button>
      </div>
    </details>
  );
}
