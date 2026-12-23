import {ftCode} from '../futu'
import { Spin } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const API_BASE = "https://n1-longbridge.johnnywwy.com/api";

export interface IntradayLinePoint {
  price: number;
  avgPrice: number;
  volume: number;
  turnover: number;
  timestamp: number;
}

interface IntradayChartProps {
  symbol: string;
  previousClose?: number;
  isDark: boolean;
  autoRefresh?: boolean;
  onQuoteUpdate?: (quote: {
    price: number;
    previousClose: number;
    change: number;
    changePercent: number;
  }) => void;
}

function getSessionConfig(symbol: string): {
  totalMinutes: number;
  ticks: Array<{ ratio: number; label: string }>;
  timeZone: string;
} {
  const upper = String(symbol || "").toUpperCase();
  if (upper.endsWith(".SH") || upper.endsWith(".SZ")) {
    return {
      totalMinutes: 240,
      timeZone: "Asia/Shanghai",
      ticks: [
        { ratio: 0, label: "09:30" },
        { ratio: 0.5, label: "11:30/13:00" },
        { ratio: 1, label: "15:00" },
      ],
    };
  }
  if (upper.endsWith(".HK")) {
    return {
      totalMinutes: 330,
      timeZone: "Asia/Hong_Kong",
      ticks: [
        { ratio: 0, label: "09:30" },
        { ratio: 150 / 330, label: "12:00/13:00" },
        { ratio: 1, label: "16:00" },
      ],
    };
  }
  return {
    totalMinutes: 390,
    timeZone: "America/New_York",
    ticks: [
      { ratio: 0, label: "09:30" },
      { ratio: 120 / 390, label: "11:30" },
      { ratio: 240 / 390, label: "13:30" },
      { ratio: 1, label: "16:00" },
    ],
  };
}

function formatPrice(val: number): string {
  if (!Number.isFinite(val)) return "—";
  return val >= 1000 ? val.toFixed(2) : val.toFixed(3);
}

function formatVolume(vol: number): string {
  if (!Number.isFinite(vol)) return "—";
  if (vol >= 1e8) return `${(vol / 1e8).toFixed(2)}亿`;
  if (vol >= 1e4) return `${(vol / 1e4).toFixed(2)}万`;
  return String(Math.round(vol));
}

function formatBarTime(ts: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

export default function IntradayChart({
  symbol,
  previousClose: propPrevClose,
  isDark,
  autoRefresh = true,
  onQuoteUpdate,
}: IntradayChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onQuoteUpdateRef = useRef(onQuoteUpdate);
  onQuoteUpdateRef.current = onQuoteUpdate;
  const [lines, setLines] = useState<IntradayLinePoint[]>([]);
  const [fetchedPrevClose, setFetchedPrevClose] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const session = useMemo(() => getSessionConfig(symbol), [symbol]);

  const prevClose = useMemo(() => {
    if (Number.isFinite(fetchedPrevClose) && (fetchedPrevClose as number) > 0) {
      return fetchedPrevClose as number;
    }
    if (Number.isFinite(propPrevClose) && (propPrevClose as number) > 0) {
      return propPrevClose as number;
    }
    return lines[0]?.price ?? 0;
  }, [fetchedPrevClose, propPrevClose, lines]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!symbol) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [intradayRes, quoteRes] = await Promise.all([
          fetch(
            `${API_BASE}/intraday/${encodeURIComponent(ftCode(symbol))}?session=RTH`,
            { cache: "no-store" },
          ),
          fetch(
            `${API_BASE}/watchlist/quotes?symbols=${encodeURIComponent(ftCode(symbol))}`,
            { cache: "no-store" },
          ).catch(() => null),
        ]);

        const intradayJson = await intradayRes.json();
        if (!intradayRes.ok || !intradayJson?.success) {
          throw new Error(intradayJson?.error || `分时加载失败 (${intradayRes.status})`);
        }
        const rawLines = Array.isArray(intradayJson.data?.lines)
          ? intradayJson.data.lines
          : [];
        const parsed: IntradayLinePoint[] = rawLines
          .map((item: Record<string, unknown>) => ({
            price: Number(item.price),
            avgPrice: Number(item.avgPrice),
            volume: Number(item.volume || 0),
            turnover: Number(item.turnover || 0),
            timestamp: new Date(String(item.timestamp || "")).getTime(),
          }))
          .filter((item: IntradayLinePoint) => Number.isFinite(item.price) && item.price > 0);

        let nextPrevClose = propPrevClose && propPrevClose > 0 ? propPrevClose : null;
        if (quoteRes && quoteRes.ok) {
          const quoteJson = await quoteRes.json().catch(() => null);
          const q = Array.isArray(quoteJson?.data) ? quoteJson.data[0] : null;
          if (q && Number.isFinite(Number(q.previousClose)) && Number(q.previousClose) > 0) {
            nextPrevClose = Number(q.previousClose);
            setFetchedPrevClose(nextPrevClose);
          }
        }

        setLines(parsed);
        if (parsed.length > 0 && onQuoteUpdateRef.current) {
          const last = parsed[parsed.length - 1];
          const base = nextPrevClose && nextPrevClose > 0 ? nextPrevClose : parsed[0].price;
          const change = last.price - base;
          const changePercent = base > 0 ? (change / base) * 100 : 0;
          onQuoteUpdateRef.current({
            price: last.price,
            previousClose: base,
            change,
            changePercent,
          });
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "分时数据加载失败");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [symbol, propPrevClose],
  );

  useEffect(() => {
    setLines([]);
    setFetchedPrevClose(null);
    setHoverIdx(null);
    void loadData(false);
  }, [symbol, loadData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadData(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadData]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const layout = useMemo(() => {
    const padTop = 28;
    const padBottom = 22;
    const padLeft = 8;
    const padRight = 8;
    const totalH = Math.max(120, size.height - padTop - padBottom);
    const volGap = 12;
    const volH = Math.max(40, Math.round(totalH * 0.22));
    const priceH = Math.max(60, totalH - volH - volGap);
    const plotW = Math.max(40, size.width - padLeft - padRight);
    return {
      padTop,
      padBottom,
      padLeft,
      padRight,
      plotW,
      priceTop: padTop,
      priceBottom: padTop + priceH,
      priceH,
      volTop: padTop + priceH + volGap,
      volBottom: padTop + priceH + volGap + volH,
      volH,
    };
  }, [size.width, size.height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const { padLeft, plotW, priceTop, priceBottom, priceH, volTop, volBottom, volH } = layout;
    const gridColor = isDark ? "#1c2333" : "#e2e8f0";
    const textMuted = isDark ? "#7c889e" : "#64748b";
    const upColor = "#f23645";
    const downColor = isDark ? "#00b87c" : "#089981";
    const priceLineColor = isDark ? "#4f8cff" : "#2563eb";
    const avgLineColor = "#f59e0b";

    // Draw outer frame & grid
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;

    // Horizontal grid lines (price pane: 5 lines)
    for (let i = 0; i <= 4; i += 1) {
      const y = Math.round(priceTop + (priceH * i) / 4) + 0.5;
      ctx.beginPath();
      if (i === 2) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = isDark ? "#475569" : "#94a3b8";
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = gridColor;
      }
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Volume pane top & bottom border
    ctx.strokeStyle = gridColor;
    ctx.beginPath();
    ctx.moveTo(padLeft, Math.round(volTop) + 0.5);
    ctx.lineTo(padLeft + plotW, Math.round(volTop) + 0.5);
    ctx.moveTo(padLeft, Math.round(volBottom) + 0.5);
    ctx.lineTo(padLeft + plotW, Math.round(volBottom) + 0.5);
    ctx.stroke();

    // Vertical time ticks & labels
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = textMuted;
    for (const tick of session.ticks) {
      const x = Math.round(padLeft + tick.ratio * plotW) + 0.5;
      if (tick.ratio > 0 && tick.ratio < 1) {
        ctx.strokeStyle = gridColor;
        ctx.beginPath();
        ctx.moveTo(x, priceTop);
        ctx.lineTo(x, volBottom);
        ctx.stroke();
      }
      ctx.textAlign = tick.ratio === 0 ? "left" : tick.ratio === 1 ? "right" : "center";
      ctx.fillText(tick.label, x, volBottom + 14);
    }

    if (!lines.length || prevClose <= 0) return;

    const totalSlots = Math.max(session.totalMinutes, lines.length);
    const xForIndex = (idx: number) =>
      padLeft + (idx / Math.max(1, totalSlots - 1)) * plotW;

    let maxDelta = 0;
    let maxVol = 1;
    for (const pt of lines) {
      maxDelta = Math.max(maxDelta, Math.abs(pt.price - prevClose));
      if (Number.isFinite(pt.avgPrice) && pt.avgPrice > 0) {
        maxDelta = Math.max(maxDelta, Math.abs(pt.avgPrice - prevClose));
      }
      if (pt.volume > maxVol) maxVol = pt.volume;
    }
    const minDelta = prevClose * 0.002;
    const halfRange = Math.max(maxDelta, minDelta) * 1.1;
    const topPrice = prevClose + halfRange;
    const bottomPrice = prevClose - halfRange;
    const yForPrice = (p: number) =>
      priceTop + ((topPrice - p) / (topPrice - bottomPrice)) * priceH;

    // Area fill under price line
    const grad = ctx.createLinearGradient(0, priceTop, 0, priceBottom);
    grad.addColorStop(0, isDark ? "rgba(79, 140, 255, 0.24)" : "rgba(37, 99, 235, 0.18)");
    grad.addColorStop(1, "rgba(79, 140, 255, 0.0)");

    ctx.beginPath();
    lines.forEach((pt, idx) => {
      const x = xForIndex(idx);
      const y = yForPrice(pt.price);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    const lastX = xForIndex(lines.length - 1);
    ctx.lineTo(lastX, priceBottom);
    ctx.lineTo(xForIndex(0), priceBottom);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Average price line (yellow)
    const hasAvg = lines.some((pt) => Number.isFinite(pt.avgPrice) && pt.avgPrice > 0);
    if (hasAvg) {
      ctx.beginPath();
      ctx.strokeStyle = avgLineColor;
      ctx.lineWidth = 1.2;
      let started = false;
      lines.forEach((pt, idx) => {
        if (!Number.isFinite(pt.avgPrice) || pt.avgPrice <= 0) return;
        const x = xForIndex(idx);
        const y = yForPrice(pt.avgPrice);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();
    }

    // Price line (blue)
    ctx.beginPath();
    ctx.strokeStyle = priceLineColor;
    ctx.lineWidth = 1.5;
    lines.forEach((pt, idx) => {
      const x = xForIndex(idx);
      const y = yForPrice(pt.price);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Latest point dot
    const lastPt = lines[lines.length - 1];
    const lastY = yForPrice(lastPt.price);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
    ctx.fillStyle = priceLineColor;
    ctx.fill();

    // Volume bars
    const barW = Math.max(1, Math.min(3, (plotW / totalSlots) * 0.72));
    lines.forEach((pt, idx) => {
      if (pt.volume <= 0) return;
      const prevBarPrice = idx > 0 ? lines[idx - 1].price : prevClose;
      const isUp = pt.price >= prevBarPrice;
      const h = Math.max(1, (pt.volume / maxVol) * (volH - 4));
      const x = xForIndex(idx) - barW / 2;
      ctx.fillStyle = isUp ? upColor : downColor;
      ctx.globalAlpha = 0.78;
      ctx.fillRect(x, volBottom - h, barW, h);
    });
    ctx.globalAlpha = 1;

    // Y-axis price & percent labels (overlay inside left/right edges like Futu)
    const pctTop = ((topPrice - prevClose) / prevClose) * 100;
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";

    ctx.textAlign = "left";
    ctx.fillStyle = upColor;
    ctx.fillText(formatPrice(topPrice), padLeft + 2, priceTop + 11);
    ctx.fillStyle = textMuted;
    ctx.fillText(formatPrice(prevClose), padLeft + 2, priceTop + priceH / 2 - 4);
    ctx.fillStyle = downColor;
    ctx.fillText(formatPrice(bottomPrice), padLeft + 2, priceBottom - 4);

    ctx.textAlign = "right";
    ctx.fillStyle = upColor;
    ctx.fillText(`+${pctTop.toFixed(2)}%`, padLeft + plotW - 2, priceTop + 11);
    ctx.fillStyle = textMuted;
    ctx.fillText("0.00%", padLeft + plotW - 2, priceTop + priceH / 2 - 4);
    ctx.fillStyle = downColor;
    ctx.fillText(`-${pctTop.toFixed(2)}%`, padLeft + plotW - 2, priceBottom - 4);

    // Crosshair
    if (hoverIdx !== null && lines[hoverIdx]) {
      const pt = lines[hoverIdx];
      const cx = Math.round(xForIndex(hoverIdx)) + 0.5;
      const cy = Math.round(yForPrice(pt.price)) + 0.5;

      ctx.save();
      ctx.strokeStyle = isDark ? "#64748b" : "#94a3b8";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, priceTop);
      ctx.lineTo(cx, volBottom);
      ctx.moveTo(padLeft, cy);
      ctx.lineTo(padLeft + plotW, cy);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = priceLineColor;
      ctx.fill();
    }
  }, [lines, prevClose, size, layout, session, isDark, hoverIdx]);

  const updateHoverFromClientX = useCallback(
    (clientX: number) => {
      const el = containerRef.current;
      if (!el || !lines.length) return;
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left - layout.padLeft;
      const totalSlots = Math.max(session.totalMinutes, lines.length);
      const rawIdx = Math.round((relX / Math.max(1, layout.plotW)) * (totalSlots - 1));
      const clamped = Math.max(0, Math.min(lines.length - 1, rawIdx));
      setHoverIdx(clamped);
    },
    [lines.length, layout.padLeft, layout.plotW, session.totalMinutes],
  );

  const activePoint = hoverIdx !== null ? lines[hoverIdx] : lines[lines.length - 1];
  const activePct =
    activePoint && prevClose > 0
      ? ((activePoint.price - prevClose) / prevClose) * 100
      : null;

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full select-none ${isDark ? "bg-[#0e121a]" : "bg-white"}`}
      onMouseMove={(e) => updateHoverFromClientX(e.clientX)}
      onMouseLeave={() => setHoverIdx(null)}
      onTouchStart={(e) => {
        if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
      }}
      onTouchMove={(e) => {
        if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
      }}
      onTouchEnd={() => setHoverIdx(null)}
    >
      {/* Top HUD strip */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex h-7 items-center gap-3 overflow-x-auto px-2.5 text-[11px] font-mono tabular-nums ${
          isDark ? "text-[#94a3b8]" : "text-slate-600"
        }`}
      >
        {activePoint ? (
          <>
            <span>{formatBarTime(activePoint.timestamp, session.timeZone)}</span>
            <span>
              价{" "}
              <strong
                className={
                  (activePct ?? 0) >= 0
                    ? "text-[#f23645]"
                    : isDark
                      ? "text-[#00b87c]"
                      : "text-[#089981]"
                }
              >
                {formatPrice(activePoint.price)}
              </strong>
            </span>
            {activePoint.avgPrice > 0 && (
              <span>
                均 <strong className="text-[#f59e0b]">{formatPrice(activePoint.avgPrice)}</strong>
              </span>
            )}
            {activePct !== null && (
              <span
                className={
                  activePct >= 0
                    ? "text-[#f23645]"
                    : isDark
                      ? "text-[#00b87c]"
                      : "text-[#089981]"
                }
              >
                {activePct >= 0 ? "+" : ""}
                {activePct.toFixed(2)}%
              </span>
            )}
            <span>量 {formatVolume(activePoint.volume)}</span>
          </>
        ) : (
          <span>分时走势</span>
        )}
      </div>

      <canvas ref={canvasRef} className="block h-full w-full" />

      {loading && (
        <div
          className={`pointer-events-none absolute inset-0 z-20 grid place-items-center ${
            isDark ? "bg-[#0b0e14]/45" : "bg-white/45"
          }`}
        >
          <Spin tip="加载分时..." />
        </div>
      )}

      {!loading && error && (
        <div className="absolute inset-0 z-20 grid place-items-center text-xs text-amber-500">
          {error}
        </div>
      )}

      {!loading && !error && lines.length === 0 && (
        <div className="absolute inset-0 z-20 grid place-items-center text-xs text-[#7c889e]">
          暂无当日分时数据
        </div>
      )}
    </div>
  );
}
