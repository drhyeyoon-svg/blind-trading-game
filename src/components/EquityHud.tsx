import { type Currency } from "@/data/marketDataSources";

type EquityHudProps = {
  realizedEquity: number;
  markToMarketEquity: number;
  markToMarketReturnRate: number;
  unrealizedReturnRate: number | null;
  unrealizedPnl: number | null;
  positionSizePercent: number;
  positionValue: number;
  currency: Currency;
};

function formatMoney(value: number, currency: Currency) {
  if (currency === "USD") {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);
  }

  return `${new Intl.NumberFormat("ko-KR").format(Math.round(value))}원`;
}

function formatPercent(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function rateColorClass(value: number) {
  if (value > 0) return "text-emerald-600";
  if (value < 0) return "text-red-600";
  return "text-slate-600";
}

export default function EquityHud({
  realizedEquity,
  markToMarketEquity,
  markToMarketReturnRate,
  unrealizedReturnRate,
  unrealizedPnl,
  positionSizePercent,
  positionValue,
  currency,
}: EquityHudProps) {
  const unrealizedPercent =
    unrealizedReturnRate !== null ? unrealizedReturnRate * 100 : null;

  return (
    <div
      className="flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1 rounded-full border border-slate-200 bg-white/90 px-3 py-2 text-sm shadow-sm"
      aria-label="현재 자산"
    >
      <span className="text-slate-600">
        실현{" "}
        <span className="font-medium text-slate-900">
          {formatMoney(realizedEquity, currency)}
        </span>
      </span>
      <span className="text-slate-300" aria-hidden="true">
        ·
      </span>
      <span className="text-slate-600">
        평가{" "}
        <span className="font-medium text-slate-900">
          {formatMoney(markToMarketEquity, currency)}
        </span>
      </span>
      <span className="text-slate-300" aria-hidden="true">
        ·
      </span>
      <span
        className={`font-semibold ${rateColorClass(markToMarketReturnRate)}`}
      >
        {formatPercent(markToMarketReturnRate)}
      </span>
      {unrealizedPercent !== null && (
        <>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className={`text-xs ${rateColorClass(unrealizedPercent)}`}>
            미실현 {formatPercent(unrealizedPercent)}
          </span>
        </>
      )}
      {unrealizedPnl !== null && (
        <>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className={`text-xs ${rateColorClass(unrealizedPnl)}`}>
            미실현 손익 {formatMoney(unrealizedPnl, currency)}
          </span>
        </>
      )}
      <span className="text-slate-300" aria-hidden="true">
        ·
      </span>
      <span className="text-xs text-slate-600">
        비중{" "}
        <span className="font-medium text-slate-900">
          {positionSizePercent}%
        </span>
      </span>
      <span className="text-slate-300" aria-hidden="true">
        ·
      </span>
      <span className="text-xs text-slate-600">
        포지션{" "}
        <span className="font-medium text-slate-900">
          {formatMoney(positionValue, currency)}
        </span>
      </span>
    </div>
  );
}
