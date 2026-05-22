export type Candle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};
  
  function formatDate(date: Date) {
    return date.toISOString().slice(0, 10);
  }
  
  function addBusinessDays(startDate: Date, businessDays: number) {
    const date = new Date(startDate);
  
    let addedDays = 0;
  
    while (addedDays < businessDays) {
      date.setDate(date.getDate() + 1);
  
      const day = date.getDay();
  
      // 토요일 6, 일요일 0 제외
      if (day !== 0 && day !== 6) {
        addedDays += 1;
      }
    }
  
    return date;
  }
  
  function generateSampleCandles(): Candle[] {
    const candles: Candle[] = [];
  
    let previousClose = 100;
    const startDate = new Date("2023-01-02");
  
    for (let i = 0; i < 220; i++) {
      const date = addBusinessDays(startDate, i);
  
      let drift = 0;
  
      // 0~49: 횡보장
      if (i < 50) {
        drift = 0.0005;
      }
  
      // 100~149: 상승장
      if (i >= 50 && i < 100) {
        drift = 0.006;
      }

      // 150~219: 하락장
      if (i >= 150) {
        drift = -0.005;
      }
  
      const volatility = 0.025;
      const randomShock = (Math.random() - 0.5) * volatility;
      const dailyReturn = drift + randomShock;
  
      const open = previousClose * (1 + (Math.random() - 0.5) * 0.01);
      const close = previousClose * (1 + dailyReturn);
  
      const high =
        Math.max(open, close) * (1 + Math.random() * 0.018);
  
      const low =
        Math.min(open, close) * (1 - Math.random() * 0.018);
  
      candles.push({
        time: formatDate(date),
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: Math.round(800_000 + Math.random() * 1_200_000),
      });
  
      previousClose = close;
    }
  
    return candles;
  }
  
  export const sampleCandles: Candle[] = generateSampleCandles();