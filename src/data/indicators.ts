import type { HistogramData, LineData, Time, WhitespaceData } from "lightweight-charts";
import type { Candle } from "./sampleCandles";

export type LineSeriesPoint = LineData<Time> | WhitespaceData<Time>;

export function alignLineDataToCandles(
  candles: Candle[],
  lineData: LineData<Time>[]
): LineSeriesPoint[] {
  const valueByTime = new Map(
    lineData.map((point) => [String(point.time), point.value])
  );

  return candles.map((candle) => {
    const time = candle.time as Time;
    const value = valueByTime.get(candle.time);

    if (value === undefined) {
      return { time };
    }

    return { time, value };
  });
}

export function alignHistogramDataToCandles(
  candles: Candle[],
  histogramData: HistogramData<Time>[]
): HistogramData<Time>[] {
  const pointByTime = new Map(
    histogramData.map((point) => [String(point.time), point])
  );

  return candles.map((candle) => {
    const time = candle.time as Time;
    const existing = pointByTime.get(candle.time);

    if (existing) {
      return existing;
    }

    return {
      time,
      value: 0,
      color: "transparent",
    };
  });
}

export function calculateMA(data: Candle[], period: number): LineData<Time>[] {
  const result: LineData<Time>[] = [];

  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) {
      continue;
    }

    const slice = data.slice(i - period + 1, i + 1);
    const sum = slice.reduce((acc, candle) => acc + candle.close, 0);
    const average = sum / period;

    result.push({
      time: data[i].time as Time,
      value: Number(average.toFixed(2)),
    });
  }

  return result;
}

export function calculateBollingerBands(
  data: Candle[],
  period = 20,
  multiplier = 2
): { upper: LineData<Time>[]; lower: LineData<Time>[] } {
  const upper: LineData<Time>[] = [];
  const lower: LineData<Time>[] = [];

  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) {
      continue;
    }

    const slice = data.slice(i - period + 1, i + 1);
    const closes = slice.map((candle) => candle.close);
    const mean = closes.reduce((acc, value) => acc + value, 0) / period;
    const variance =
      closes.reduce((acc, value) => acc + (value - mean) ** 2, 0) / period;
    const stdDev = Math.sqrt(variance);

    upper.push({
      time: data[i].time as Time,
      value: Number((mean + multiplier * stdDev).toFixed(2)),
    });
    lower.push({
      time: data[i].time as Time,
      value: Number((mean - multiplier * stdDev).toFixed(2)),
    });
  }

  return { upper, lower };
}

export function calculateRSI(data: Candle[], period = 14): LineData<Time>[] {
  const result: LineData<Time>[] = [];

  if (data.length <= period) {
    return result;
  }

  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i += 1) {
    const change = data[i].close - data[i - 1].close;
    if (change >= 0) {
      avgGain += change;
    } else {
      avgLoss -= change;
    }
  }

  avgGain /= period;
  avgLoss /= period;

  const firstRsi =
    avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  result.push({
    time: data[period].time as Time,
    value: Number(firstRsi.toFixed(2)),
  });

  for (let i = period + 1; i < data.length; i += 1) {
    const change = data[i].close - data[i - 1].close;
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    const rsi =
      avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

    result.push({
      time: data[i].time as Time,
      value: Number(rsi.toFixed(2)),
    });
  }

  return result;
}

function computeEmaArray(values: number[], period: number): number[] {
  const result = new Array<number>(values.length).fill(Number.NaN);

  if (values.length < period) {
    return result;
  }

  let ema = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  result[period - 1] = ema;

  const multiplier = 2 / (period + 1);

  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * multiplier + ema * (1 - multiplier);
    result[i] = ema;
  }

  return result;
}

function computeEmaFromLineData(
  lineData: LineData<Time>[],
  period: number
): LineData<Time>[] {
  const values = lineData.map((point) => point.value);
  const emaValues = computeEmaArray(values, period);

  const result: LineData<Time>[] = [];

  for (let i = 0; i < lineData.length; i += 1) {
    const value = emaValues[i];
    if (!Number.isFinite(value)) {
      continue;
    }

    result.push({
      time: lineData[i].time,
      value: Number(value.toFixed(4)),
    });
  }

  return result;
}

export type MacdResult = {
  macdLine: LineData<Time>[];
  signalLine: LineData<Time>[];
  histogram: HistogramData<Time>[];
};

export function calculateMACD(
  data: Candle[],
  fast = 12,
  slow = 26,
  signal = 9
): MacdResult {
  const closes = data.map((candle) => candle.close);
  const fastEma = computeEmaArray(closes, fast);
  const slowEma = computeEmaArray(closes, slow);

  const macdLine: LineData<Time>[] = [];

  for (let i = slow - 1; i < data.length; i += 1) {
    const fastValue = fastEma[i];
    const slowValue = slowEma[i];

    if (!Number.isFinite(fastValue) || !Number.isFinite(slowValue)) {
      continue;
    }

    macdLine.push({
      time: data[i].time as Time,
      value: Number((fastValue - slowValue).toFixed(4)),
    });
  }

  const signalLine = computeEmaFromLineData(macdLine, signal);
  const signalByTime = new Map(
    signalLine.map((point) => [String(point.time), point.value])
  );

  const histogram: HistogramData<Time>[] = [];

  for (const point of macdLine) {
    const signalValue = signalByTime.get(String(point.time));
    if (signalValue === undefined) {
      continue;
    }

    const value = Number((point.value - signalValue).toFixed(4));

    histogram.push({
      time: point.time,
      value,
      color:
        value >= 0 ? "rgba(22, 163, 74, 0.55)" : "rgba(220, 38, 38, 0.55)",
    });
  }

  return {
    macdLine,
    signalLine,
    histogram,
  };
}

export function buildVolumeHistogramData(
  data: Candle[]
): HistogramData<Time>[] {
  return data.map((candle) => {
    const isUp = candle.close >= candle.open;

    return {
      time: candle.time as Time,
      value: candle.volume ?? 0,
      color: isUp
        ? "rgba(22, 163, 74, 0.45)"
        : "rgba(220, 38, 38, 0.45)",
    };
  });
}

export function hasVolumeData(data: Candle[]): boolean {
  return data.some(
    (candle) =>
      typeof candle.volume === "number" &&
      Number.isFinite(candle.volume) &&
      candle.volume > 0
  );
}
