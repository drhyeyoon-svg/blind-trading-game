"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  CandlestickData,
  IChartApi,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  IRange,
  LineStyle,
  SeriesMarker,
  Time,
  ColorType,
} from "lightweight-charts";
import {
  alignHistogramDataToCandles,
  alignLineDataToCandles,
  buildVolumeHistogramData,
  calculateBollingerBands,
  calculateMA,
  calculateMACD,
  calculateRSI,
  hasVolumeData,
} from "@/data/indicators";
import { Candle } from "@/data/sampleCandles";

export type ChartMarkerAction = "enter_long" | "enter_short" | "sell" | "cover";

export type ChartTradeMarker = {
  date: string;
  action: ChartMarkerAction;
};

export type IndicatorOptions = {
  showRSI: boolean;
  showBollinger: boolean;
  showMACD: boolean;
};

export const DEFAULT_INDICATOR_OPTIONS: IndicatorOptions = {
  showRSI: false,
  showBollinger: false,
  showMACD: false,
};

type CandleChartProps = {
  data: Candle[];
  markers?: ChartTradeMarker[];
  hideDateAxis?: boolean;
  hidePriceAxis?: boolean;
  indicators?: IndicatorOptions;
};

const MAIN_CHART_HEIGHT = 560;
const SUB_CHART_HEIGHT = 180;
const VOLUME_SCALE_ID = "volume";
const VISIBLE_BARS_MAX = 160;
const VISIBLE_BARS_MIN = 140;

const SHARED_TIME_SCALE_OPTIONS = {
  borderColor: "#cbd5e1",
  barSpacing: 9,
  minBarSpacing: 5,
  rightOffset: 4,
  fixLeftEdge: false,
  fixRightEdge: false,
  lockVisibleTimeRangeOnResize: true,
  secondsVisible: false,
} as const;

function convertToSeriesMarkers(
  markers: ChartTradeMarker[]
): SeriesMarker<Time>[] {
  return markers.map((marker) => {
    if (marker.action === "enter_long") {
      return {
        time: marker.date as Time,
        position: "belowBar",
        color: "#059669",
        shape: "arrowUp",
        text: "LONG",
      };
    }

    if (marker.action === "sell") {
      return {
        time: marker.date as Time,
        position: "aboveBar",
        color: "#059669",
        shape: "arrowDown",
        text: "SELL",
      };
    }

    if (marker.action === "enter_short") {
      return {
        time: marker.date as Time,
        position: "aboveBar",
        color: "#dc2626",
        shape: "arrowDown",
        text: "SHORT",
      };
    }

    return {
      time: marker.date as Time,
      position: "belowBar",
      color: "#dc2626",
      shape: "arrowUp",
      text: "COVER",
    };
  });
}

function getVisibleLogicalRange(dataLength: number): IRange<number> {
  const visibleBars = Math.min(
    VISIBLE_BARS_MAX,
    Math.max(dataLength + 4, VISIBLE_BARS_MIN)
  );
  const from = Math.max(dataLength - visibleBars, 0);
  const to = dataLength + 4;

  return { from, to };
}

function getTimeScaleOptions(hideDateAxis: boolean) {
  return {
    ...SHARED_TIME_SCALE_OPTIONS,
    visible: !hideDateAxis,
    timeVisible: !hideDateAxis,
    tickMarkFormatter: hideDateAxis ? () => "" : undefined,
  };
}

function createBaseChartOptions(height: number, hideDateAxis: boolean) {
  return {
    width: 0,
    height,
    autoSize: true,
    handleScroll: false,
    handleScale: false,
    layout: {
      background: { type: ColorType.Solid, color: "#ffffff" },
      textColor: "#334155",
      fontSize: 12,
    },
    grid: {
      vertLines: { color: "#f1f5f9" },
      horzLines: { color: "#e2e8f0" },
    },
    rightPriceScale: {
      borderColor: "#cbd5e1",
    },
    timeScale: getTimeScaleOptions(hideDateAxis),
    crosshair: {
      mode: 1 as const,
    },
  };
}

export default function CandleChart({
  data,
  markers = [],
  hideDateAxis = false,
  hidePriceAxis = false,
  indicators = DEFAULT_INDICATOR_OPTIONS,
}: CandleChartProps) {
  const mainChartContainerRef = useRef<HTMLDivElement | null>(null);
  const rsiChartContainerRef = useRef<HTMLDivElement | null>(null);
  const macdChartContainerRef = useRef<HTMLDivElement | null>(null);

  const mainChartRef = useRef<IChartApi | null>(null);
  const rsiChartRef = useRef<IChartApi | null>(null);
  const macdChartRef = useRef<IChartApi | null>(null);

  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const ma5SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const ma20SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  const rsiSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdLineSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdSignalSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdHistogramSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);

  const dataLengthRef = useRef(data.length);
  const hideDateAxisRef = useRef(hideDateAxis);
  const hidePriceAxisRef = useRef(hidePriceAxis);

  const showVolume = useMemo(() => hasVolumeData(data) || data.length > 0, [data]);
  const bollingerBands = useMemo(
    () => calculateBollingerBands(data, 20, 2),
    [data]
  );
  const rsiData = useMemo(() => calculateRSI(data, 14), [data]);
  const macdData = useMemo(() => calculateMACD(data, 12, 26, 9), [data]);

  const alignedRsiData = useMemo(
    () => alignLineDataToCandles(data, rsiData),
    [data, rsiData]
  );
  const alignedMacdLine = useMemo(
    () => alignLineDataToCandles(data, macdData.macdLine),
    [data, macdData.macdLine]
  );
  const alignedMacdSignal = useMemo(
    () => alignLineDataToCandles(data, macdData.signalLine),
    [data, macdData.signalLine]
  );
  const alignedMacdHistogram = useMemo(
    () => alignHistogramDataToCandles(data, macdData.histogram),
    [data, macdData.histogram]
  );

  const applyChartWidthsRef = useRef<() => void>(() => {});
  const applyVisibleRangeRef = useRef<(dataLength: number) => void>(() => {});
  const syncSubChartDataRef = useRef<() => void>(() => {});

  dataLengthRef.current = data.length;
  hideDateAxisRef.current = hideDateAxis;
  hidePriceAxisRef.current = hidePriceAxis;

  applyChartWidthsRef.current = () => {
    const width = mainChartContainerRef.current?.clientWidth ?? 0;
    if (width <= 0) {
      return;
    }

    mainChartRef.current?.applyOptions({ width });
    rsiChartRef.current?.applyOptions({ width });
    macdChartRef.current?.applyOptions({ width });
  };

  applyVisibleRangeRef.current = (dataLength: number) => {
    const range = getVisibleLogicalRange(dataLength);

    mainChartRef.current?.timeScale().setVisibleLogicalRange(range);
    rsiChartRef.current?.timeScale().setVisibleLogicalRange(range);
    macdChartRef.current?.timeScale().setVisibleLogicalRange(range);
  };

  syncSubChartDataRef.current = () => {
    rsiSeriesRef.current?.setData(alignedRsiData);
    macdLineSeriesRef.current?.setData(alignedMacdLine);
    macdSignalSeriesRef.current?.setData(alignedMacdSignal);
    macdHistogramSeriesRef.current?.setData(alignedMacdHistogram);
  };

  useEffect(() => {
    if (!mainChartContainerRef.current) {
      return;
    }

    const container = mainChartContainerRef.current;

    const chart = createChart(
      container,
      createBaseChartOptions(MAIN_CHART_HEIGHT, hideDateAxisRef.current)
    );

    chart.priceScale("right").applyOptions({
      scaleMargins: {
        top: 0.08,
        bottom: 0.24,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#16a34a",
      downColor: "#dc2626",
      borderUpColor: "#16a34a",
      borderDownColor: "#dc2626",
      wickUpColor: "#16a34a",
      wickDownColor: "#dc2626",
      priceLineVisible: true,
      lastValueVisible: true,
    });

    const ma5Series = chart.addSeries(LineSeries, {
      color: "#2563eb",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const ma20Series = chart.addSeries(LineSeries, {
      color: "#f59e0b",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const volumeSeries = chart.addSeries(
      HistogramSeries,
      {
        priceScaleId: VOLUME_SCALE_ID,
        priceLineVisible: false,
        lastValueVisible: false,
      },
      0
    );

    chart.priceScale(VOLUME_SCALE_ID).applyOptions({
      scaleMargins: {
        top: 0.78,
        bottom: 0,
      },
      visible: false,
    });

    const bbUpperSeries = chart.addSeries(LineSeries, {
      color: "rgba(147, 51, 234, 0.75)",
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const bbLowerSeries = chart.addSeries(LineSeries, {
      color: "rgba(100, 116, 139, 0.75)",
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const markerApi = createSeriesMarkers(candleSeries, []);

    mainChartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ma5SeriesRef.current = ma5Series;
    ma20SeriesRef.current = ma20Series;
    volumeSeriesRef.current = volumeSeries;
    bbUpperSeriesRef.current = bbUpperSeries;
    bbLowerSeriesRef.current = bbLowerSeries;
    markersRef.current = markerApi;

    applyChartWidthsRef.current();
    applyVisibleRangeRef.current(dataLengthRef.current);

    const handleResize = () => {
      applyChartWidthsRef.current();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      mainChartRef.current = null;
      candleSeriesRef.current = null;
      ma5SeriesRef.current = null;
      ma20SeriesRef.current = null;
      volumeSeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!indicators.showRSI || !rsiChartContainerRef.current) {
      return;
    }

    const container = rsiChartContainerRef.current;
    const chart = createChart(
      container,
      createBaseChartOptions(SUB_CHART_HEIGHT, hideDateAxisRef.current)
    );

    chart.priceScale("right").applyOptions({
      scaleMargins: {
        top: 0.1,
        bottom: 0.1,
      },
    });

    const rsiSeries = chart.addSeries(LineSeries, {
      color: "#7c3aed",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: !hidePriceAxisRef.current,
    });

    rsiSeries.createPriceLine({
      price: 70,
      color: "rgba(239, 68, 68, 0.7)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: false,
      title: "",
    });

    rsiSeries.createPriceLine({
      price: 30,
      color: "rgba(34, 197, 94, 0.7)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: false,
      title: "",
    });

    rsiChartRef.current = chart;
    rsiSeriesRef.current = rsiSeries;

    syncSubChartDataRef.current();
    applyChartWidthsRef.current();
    applyVisibleRangeRef.current(dataLengthRef.current);

    const handleResize = () => {
      applyChartWidthsRef.current();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      rsiChartRef.current = null;
      rsiSeriesRef.current = null;
    };
  }, [indicators.showRSI]);

  useEffect(() => {
    if (!indicators.showMACD || !macdChartContainerRef.current) {
      return;
    }

    const container = macdChartContainerRef.current;
    const chart = createChart(
      container,
      createBaseChartOptions(SUB_CHART_HEIGHT, hideDateAxisRef.current)
    );

    const macdLineSeries = chart.addSeries(LineSeries, {
      color: "#2563eb",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: !hidePriceAxisRef.current,
    });

    const macdSignalSeries = chart.addSeries(LineSeries, {
      color: "#f59e0b",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: !hidePriceAxisRef.current,
    });

    const macdHistogramSeries = chart.addSeries(HistogramSeries, {
      priceLineVisible: false,
      lastValueVisible: false,
    });

    macdChartRef.current = chart;
    macdLineSeriesRef.current = macdLineSeries;
    macdSignalSeriesRef.current = macdSignalSeries;
    macdHistogramSeriesRef.current = macdHistogramSeries;

    syncSubChartDataRef.current();
    applyChartWidthsRef.current();
    applyVisibleRangeRef.current(dataLengthRef.current);

    const handleResize = () => {
      applyChartWidthsRef.current();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      macdChartRef.current = null;
      macdLineSeriesRef.current = null;
      macdSignalSeriesRef.current = null;
      macdHistogramSeriesRef.current = null;
    };
  }, [indicators.showMACD]);

  useEffect(() => {
    if (
      !mainChartRef.current ||
      !candleSeriesRef.current ||
      !ma5SeriesRef.current ||
      !ma20SeriesRef.current ||
      !volumeSeriesRef.current ||
      !bbUpperSeriesRef.current ||
      !bbLowerSeriesRef.current
    ) {
      return;
    }

    const chartData: CandlestickData<Time>[] = data.map((candle) => ({
      time: candle.time as Time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    }));

    candleSeriesRef.current.setData(chartData);
    ma5SeriesRef.current.setData(calculateMA(data, 5));
    ma20SeriesRef.current.setData(calculateMA(data, 20));
    volumeSeriesRef.current.setData(buildVolumeHistogramData(data));

    bbUpperSeriesRef.current.setData(
      indicators.showBollinger ? bollingerBands.upper : []
    );
    bbLowerSeriesRef.current.setData(
      indicators.showBollinger ? bollingerBands.lower : []
    );

    syncSubChartDataRef.current();
    applyVisibleRangeRef.current(data.length);
    applyChartWidthsRef.current();
  }, [
    data,
    indicators.showBollinger,
    bollingerBands,
    alignedRsiData,
    alignedMacdLine,
    alignedMacdSignal,
    alignedMacdHistogram,
  ]);

  useEffect(() => {
    if (!markersRef.current) {
      return;
    }

    const visibleDateSet = new Set(data.map((candle) => candle.time));
    const visibleMarkers = markers.filter((marker) =>
      visibleDateSet.has(marker.date)
    );

    markersRef.current.setMarkers(convertToSeriesMarkers(visibleMarkers));
  }, [markers, data]);

  useEffect(() => {
    const timeScaleOptions = getTimeScaleOptions(hideDateAxis);

    mainChartRef.current?.applyOptions({
      timeScale: timeScaleOptions,
      rightPriceScale: {
        visible: !hidePriceAxis,
      },
    });

    rsiChartRef.current?.applyOptions({
      timeScale: timeScaleOptions,
      rightPriceScale: {
        visible: !hidePriceAxis,
      },
    });

    macdChartRef.current?.applyOptions({
      timeScale: timeScaleOptions,
      rightPriceScale: {
        visible: !hidePriceAxis,
      },
    });

    if (
      !mainChartRef.current ||
      !candleSeriesRef.current ||
      !ma5SeriesRef.current ||
      !ma20SeriesRef.current ||
      !bbUpperSeriesRef.current ||
      !bbLowerSeriesRef.current
    ) {
      return;
    }

    candleSeriesRef.current.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: !hidePriceAxis,
    });
    ma5SeriesRef.current.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });
    ma20SeriesRef.current.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });
    bbUpperSeriesRef.current.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });
    bbLowerSeriesRef.current.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });

    rsiSeriesRef.current?.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });

    macdLineSeriesRef.current?.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });
    macdSignalSeriesRef.current?.applyOptions({
      lastValueVisible: !hidePriceAxis,
      priceLineVisible: false,
    });

    applyVisibleRangeRef.current(dataLengthRef.current);
  }, [hideDateAxis, hidePriceAxis]);

  return (
    <div className="w-full rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <div className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-full bg-blue-600" />
          <span className="text-slate-700">MA5</span>
        </div>

        <div className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-full bg-amber-500" />
          <span className="text-slate-700">MA20</span>
        </div>

        {showVolume && (
          <div className="flex items-center gap-1">
            <span className="h-3 w-3 rounded-sm bg-emerald-500/50" />
            <span className="text-slate-700">Volume</span>
          </div>
        )}

        {indicators.showBollinger && (
          <div className="flex items-center gap-1">
            <span className="h-3 w-3 rounded-full bg-purple-500/70" />
            <span className="text-slate-700">BB</span>
          </div>
        )}

        <div className="flex items-center gap-1">
          <span className="font-bold text-emerald-600">▲</span>
          <span className="text-slate-700">LONG</span>
        </div>

        <div className="flex items-center gap-1">
          <span className="font-bold text-emerald-600">▼</span>
          <span className="text-slate-700">SELL</span>
        </div>

        <div className="flex items-center gap-1">
          <span className="font-bold text-red-600">▼</span>
          <span className="text-slate-700">SHORT</span>
        </div>

        <div className="flex items-center gap-1">
          <span className="font-bold text-red-600">▲</span>
          <span className="text-slate-700">COVER</span>
        </div>
      </div>

      <div ref={mainChartContainerRef} className="h-[560px] w-full" />

      {indicators.showRSI && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="mb-2 text-xs font-medium text-slate-500">RSI (14)</p>
          <div ref={rsiChartContainerRef} className="h-[180px] w-full" />
        </div>
      )}

      {indicators.showMACD && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="mb-2 text-xs font-medium text-slate-500">
            MACD (12, 26, 9)
          </p>
          <div ref={macdChartContainerRef} className="h-[180px] w-full" />
        </div>
      )}
    </div>
  );
}
