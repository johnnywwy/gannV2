import {
  BorderHorizontalOutlined,
  BorderVerticleOutlined,
  ClearOutlined,
  DeleteOutlined,
  DollarOutlined,
  EyeOutlined,
  FunctionOutlined,
  GatewayOutlined,
  LineOutlined,
  LockOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlusOutlined,
  RiseOutlined,
  SettingOutlined,
  StockOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import {
  Button,
  ConfigProvider,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popover,
  Select,
  Slider,
  Space,
  Spin,
  Switch,
  Tag,
  Tooltip,
  message,
  theme,
} from "antd";
import {
  dispose,
  init,
  registerIndicator,
  registerOverlay,
  type Chart,
  type DataLoadMore,
  type DataLoadType,
  type IndicatorTemplate,
  type KLineData,
  type OverlayCreate,
  type OverlayTemplate,
  type Period,
} from "klinecharts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import IntradayChart from "./IntradayChart";
import {
  GANN_PROJECTION_EVENT,
  readGannProjectionResult,
  saveGannBridgeSelection,
  saveGannTrendSegments,
  saveGannProjectionResult,
  type GannProjectionPayload,
} from "../utils/gannBridge";
import { readKLineActiveSymbol, saveKLineActiveSymbol } from "../utils/kLineStore";
import {
  findNumberPosition,
  generateGannMatrix,
  getTrendExtensionPoints,
  type Trend,
} from "../utils/squareNine";
import {
  calculateMajorTurningPoints,
  buildDailyTrendSegments,
  readStoredTurningThreshold,
  formatDateFromTimestamp,
  normalizeTurningThreshold,
  saveTurningThreshold,
  type TurningPoint,
  type TurningPointKind,
  type DailyTrendSegment,
} from "../utils/turningPoints";

type PeriodOption = {
  label: string;
  value: string;
  period: Period;
};

type DrawingTool = {
  label: string;
  icon: React.ReactNode;
  overlay: string;
};

type TurningPointMarkerData = {
  kind: TurningPointKind;
  label: string;
};

type ProjectionLineData = {
  kind: "main" | "cross";
  label: string;
};

type DailyTrendSegmentOverlayData = {
  direction: "up" | "down";
  intervalDays: number;
};

type NtpSignalData = {
  text: string;
  side: "buy" | "sell";
  slot: number;
};

type LmacdData = {
  diff?: number;
  dea?: number;
  macd?: number;
};

type LmacdSignalKind =
  | "bottomBuy"
  | "topSell"
  | "bullishDivergence"
  | "bearishDivergence"
  | "bottomDisappear"
  | "topDisappear";

type BackendNtpSignal = {
  timestamp: number;
  value: number;
  text: string;
  side: "buy" | "sell";
};

type BackendLmacdSignal = {
  timestamp: number;
  value: number;
  text: string;
  kind: LmacdSignalKind;
};

type BackendBarIndicators = {
  ntpSignals: BackendNtpSignal[];
  lmacd?: LmacdData;
  lmacdSignals: BackendLmacdSignal[];
};

type BackendKLineData = KLineData & {
  backendIndicators?: BackendBarIndicators;
};

type BackendIndicatorIndex = {
  ntpSignals: Map<number, BackendNtpSignal[]>;
  lmacdValues: Map<number, LmacdData>;
  lmacdSignals: Map<number, BackendLmacdSignal[]>;
};

type LmacdSignalData = {
  text: string;
  kind: LmacdSignalKind;
  slot: number;
};

type TurningPointHover = TurningPoint & {
  x: number;
  y: number;
  roundedValue: number;
};

type AdjustType = 0 | 1;
type ChartThemeMode = "dark" | "light";

const CHART_THEME_STORAGE_KEY = "gann_v2_kline_theme_v1";
let activeChartThemeMode: ChartThemeMode = "dark";

function readStoredChartTheme(): ChartThemeMode {
  try {
    return window.localStorage.getItem(CHART_THEME_STORAGE_KEY) === "light"
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}

function getChartStyles(mode: ChartThemeMode, version: 1 | 2) {
  const isDark = mode === "dark";
  return {
    grid: {
      horizontal: {
        color: isDark ? "#1a2232" : "#e6edf5",
        size: 1,
        style: "solid" as const,
        dashedValue: [],
      },
      vertical: {
        color: isDark ? "#161d2b" : "#edf2f7",
        size: 1,
        style: "solid" as const,
        dashedValue: [],
      },
    },
    separator: {
      size: 1,
      color: isDark ? "#1f2838" : "#e2e8f0",
      fill: true,
      activeBackgroundColor: "rgba(47, 107, 255, 0.18)",
    },
    xAxis: {
      axisLine: { color: isDark ? "#1f2838" : "#e2e8f0", size: 1 },
      tickLine: { color: isDark ? "#1f2838" : "#e2e8f0", size: 1 },
      tickText: { color: isDark ? "#94a3b8" : "#475569", size: 11 },
    },
    yAxis: {
      size: 70,
      axisLine: { color: isDark ? "#1f2838" : "#e2e8f0", size: 1 },
      tickLine: { color: isDark ? "#1f2838" : "#e2e8f0", size: 1 },
      tickText: { color: isDark ? "#94a3b8" : "#475569", size: 11 },
    },
    candle: {
      ...(version === 2 ? { tooltip: { showRule: "none" as const } } : {}),
      bar: {
        upColor: "#f23645",
        downColor: isDark ? "#00b87c" : "#089981",
        noChangeColor: "#64748b",
        upBorderColor: "#f23645",
        downBorderColor: isDark ? "#00b87c" : "#089981",
        noChangeBorderColor: "#64748b",
        upWickColor: "#f23645",
        downWickColor: isDark ? "#00b87c" : "#089981",
        noChangeWickColor: "#64748b",
      },
      priceMark: {
        high: { color: isDark ? "#cbd5e1" : "#334155", textSize: 11 },
        low: { color: isDark ? "#cbd5e1" : "#334155", textSize: 11 },
        last: {
          line: {
            show: true,
            style: "dashed" as const,
            dashedValue: [4, 4],
            size: 1,
          },
          text: { show: true, size: 11, color: "#ffffff", borderRadius: 2 },
        },
      },
    },
    ...(version === 2
      ? {
          indicator: {
            tooltip: {
              showRule: "follow_cross" as const,
              title: {
                showName: true,
                showParams: false,
                color: isDark ? "#cbd5e1" : "#334155",
                size: 11,
              },
            },
          },
        }
      : {}),
    crosshair: {
      horizontal: {
        line: {
          color: isDark ? "#64748b" : "#94a3b8",
          size: 1,
          style: "dashed" as const,
          dashedValue: [4, 4],
        },
        text: { color: "#ffffff", backgroundColor: "#2f6bff", size: 11 },
      },
      vertical: {
        line: {
          color: isDark ? "#64748b" : "#94a3b8",
          size: 1,
          style: "dashed" as const,
          dashedValue: [4, 4],
        },
        text: { color: "#ffffff", backgroundColor: "#2f6bff", size: 11 },
      },
    },
  };
}

type WatchSymbol = {
  ticker: string;
  name: string;
  market: string;
  category?: string;
  nameCn?: string;
  nameHk?: string;
  nameEn?: string;
  exchange?: string;
  currency?: string;
  board?: string;
  watchedAt?: string;
  watchedPrice?: string;
  groupId?: number | null;
  groupName?: string;
  isSignalGroup?: boolean;
  pricePrecision: number;
  volumePrecision: number;
};

type SecuritySearchResult = {
  symbol: string;
  ticker?: string;
  code?: string;
  market?: string;
  name?: string;
  nameCn?: string;
  nameHk?: string;
  nameEn?: string;
  exchange?: string;
  currency?: string;
  board?: string;
};

const defaultSymbol = {
  ticker: "TSLA.US",
  name: "Tesla",
  market: "US",
  category: "us",
  pricePrecision: 2,
  volumePrecision: 2,
};

const API_BASE = "https://n1-longbridge.johnnywwy.com/api";
const WS_KLINE_BASE = "wss://n1-longbridge.johnnywwy.com/ws/kline";
const STOCKS_API_URL = `${API_BASE}/stocks`;
const WATCHLIST_SYMBOLS_API_URL = `${API_BASE}/watchlist/symbols`;
const SECURITY_SEARCH_API_URL = `${API_BASE}/securities/search`;
const MARKET_API_BASE = `${API_BASE}/kline`;
const INIT_KLINE_REQUEST_COUNT = 300;
const HISTORY_KLINE_REQUEST_COUNT = 500;
const MIN_KLINE_REQUEST_COUNT = 300;
const MAX_KLINE_REQUEST_COUNT = 12_000;
const DAILY_REQUEST_WINDOW_DAYS = 10_000;
const HOUR_REQUEST_WINDOW_DAYS = 120;
const MINUTE_REQUEST_WINDOW_DAYS = 7;
const HISTORY_LOAD_DEBOUNCE_MS = 280;
const REQUEST_NOW_BUCKET_MS = 30_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MARKET_REQUEST_CACHE_MS = 60_000;
const MARKET_REQUEST_CACHE_MAX = 60;
const WATCH_SYMBOLS_CACHE_KEY = "gann_v2_watch_symbols_cache_v1";
const MAX_SCROLL_DISTANCE = 10_000_000;
const KLINE_RIGHT_OFFSET = 96;
const KLINE_MAX_RIGHT_OFFSET = 720;
const INDICATOR_PANE_ID = "indicator_pane";
const TREND_TURNING_GROUP_ID = "trend-turning-points";
const GANN_PROJECTION_GROUP_ID = "gann-projection-lines";
const NTP_SIGNAL_GROUP_ID = "ntp-signals";
const LMACD_SIGNAL_GROUP_ID = "lmacd-signals";
const ORB_OVERLAY_GROUP_ID = "orb-overlays";
const DAILY_TREND_GROUP_ID = "daily-trend-segments";
const PRICE_GAP_GROUP_ID = "price-gaps";
const NTP_INDICATOR = "NTP";
const ORB_INDICATOR = "ORB";
const ORB_RANGE_MINUTES = 30;
const GANN_PROJECTION_LOOP = 9;
const GANN_PROJECTION_POINT_LIMIT = 10;
const visibleStockCategoryValues = new Set(["us", "hk", "cn"]);
const stockCategoryOptions = [
  { label: "美股", value: "us" },
  { label: "港股", value: "hk" },
  { label: "A股", value: "cn" },
];
const inflightMarketRequests = new Map<
  string,
  Promise<{ bars: KLineData[]; more: DataLoadMore }>
>();
const marketRequestCache = new Map<
  string,
  { expiresAt: number; data: { bars: KLineData[]; more: DataLoadMore } }
>();

const periodOptions: PeriodOption[] = [
  { label: "分时", value: "intraday", period: { type: "minute", span: 1 } },
  { label: "1分", value: "1m", period: { type: "minute", span: 1 } },
  { label: "3分", value: "3m", period: { type: "minute", span: 3 } },
  { label: "5分", value: "5m", period: { type: "minute", span: 5 } },
  { label: "15分", value: "15m", period: { type: "minute", span: 15 } },
  { label: "1小时", value: "1h", period: { type: "hour", span: 1 } },
  { label: "3小时", value: "3h", period: { type: "hour", span: 3 } },
  { label: "4小时", value: "4h", period: { type: "hour", span: 4 } },
  { label: "日", value: "1d", period: { type: "day", span: 1 } },
  { label: "周", value: "1w", period: { type: "week", span: 1 } },
  { label: "月", value: "1M", period: { type: "month", span: 1 } },
  { label: "季", value: "1q", period: { type: "month", span: 3 } },
  { label: "年", value: "1y", period: { type: "year", span: 1 } },
];

const mainIndicators = ["MA", "EMA", "BOLL", ORB_INDICATOR];
const paneIndicators = ["VOL", "MACD", "LMACD", NTP_INDICATOR, "KDJ", "RSI", "WR"];
const defaultPaneIndicators = ["LMACD", NTP_INDICATOR];
const drawablePaneIndicators = paneIndicators.filter(
  (name) => name !== NTP_INDICATOR,
);
const adjustOptions: Array<{ label: string; value: AdjustType }> = [
  { label: "除权", value: 0 },
  { label: "前复权", value: 1 },
];

const drawingTools: DrawingTool[] = [
  { label: "趋势线", icon: <LineOutlined />, overlay: "segment" },
  { label: "射线", icon: <RiseOutlined />, overlay: "rayLine" },
  {
    label: "水平线",
    icon: <BorderHorizontalOutlined />,
    overlay: "horizontalStraightLine",
  },
  {
    label: "垂直线",
    icon: <BorderVerticleOutlined />,
    overlay: "verticalStraightLine",
  },
  { label: "价格线", icon: <DollarOutlined />, overlay: "priceLine" },
  { label: "价格通道", icon: <GatewayOutlined />, overlay: "priceChannelLine" },
  { label: "斐波那契", icon: <FunctionOutlined />, overlay: "fibonacciLine" },
];

const turningPointTheme: Record<
  TurningPointKind,
  {
    textColor: string;
    backgroundColor: string;
    borderColor: string;
    lineColor: string;
    popupShadow: string;
  }
> = {
  // 文字统一黑色；高点/低点只通过标注背景色区分。
  high: {
    textColor: "#111827",
    backgroundColor: "rgba(242, 54, 69, 0.18)",
    borderColor: "rgba(242, 54, 69, 0.78)",
    lineColor: "rgba(242, 54, 69, 0.42)",
    popupShadow: "0 12px 30px rgba(242, 54, 69, 0.12)",
  },
  low: {
    textColor: "#111827",
    backgroundColor: "rgba(8, 153, 129, 0.18)",
    borderColor: "rgba(8, 153, 129, 0.78)",
    lineColor: "rgba(8, 153, 129, 0.42)",
    popupShadow: "0 12px 30px rgba(8, 153, 129, 0.12)",
  },
};

function getTurningPointTheme(kind: TurningPointKind) {
  if (activeChartThemeMode === "dark") {
    return kind === "high"
      ? {
          textColor: "#ff9aa2",
          backgroundColor: "rgba(242, 54, 69, 0.24)",
          borderColor: "rgba(255, 107, 120, 0.85)",
          lineColor: "rgba(242, 54, 69, 0.45)",
          popupShadow: "0 12px 30px rgba(0, 0, 0, 0.45)",
        }
      : {
          textColor: "#6ee7b7",
          backgroundColor: "rgba(16, 185, 129, 0.24)",
          borderColor: "rgba(52, 211, 153, 0.85)",
          lineColor: "rgba(16, 185, 129, 0.45)",
          popupShadow: "0 12px 30px rgba(0, 0, 0, 0.45)",
        };
  }
  return turningPointTheme[kind];
}

type PriceGapOverlayData = {
  direction: "up" | "down";
  low: number;
  high: number;
};

const priceGapOverlay: OverlayTemplate<PriceGapOverlayData> = {
  name: "priceGap",
  totalStep: 3,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, bounding }) => {
    if (coordinates.length < 2) return [];
    const [start, end] = coordinates;
    if (!start || !end) return [];
    const leftX = Math.max(0, start.x);
    const rightX = Math.min(bounding.width, Math.max(leftX, end.x));
    if (leftX > bounding.width || rightX <= leftX) return [];
    const topY = Math.min(start.y, end.y);
    const bottomY = Math.max(start.y, end.y);
    const height = Math.max(2, bottomY - topY);
    const isDark = activeChartThemeMode === "dark";
    const fill = isDark
      ? "rgba(148, 163, 184, 0.16)"
      : "rgba(148, 163, 184, 0.18)";

    return [
      {
        type: "rect",
        attrs: {
          x: leftX,
          y: topY,
          width: rightX - leftX,
          height,
        },
        styles: {
          style: "fill",
          color: fill,
        },
        ignoreEvent: true,
      },
    ];
  },
};

registerOverlay(priceGapOverlay);

function renderPriceGapOverlays(
  chart: Chart | null,
  bars: KLineData[],
  visible: boolean,
) {
  if (!chart) return;
  chart.removeOverlay({ groupId: PRICE_GAP_GROUP_ID });
  if (!visible || bars.length < 2) return;

  const gaps: Array<{
    timestamp: number;
    endTimestamp: number;
    direction: "up" | "down";
    low: number;
    high: number;
  }> = [];

  for (let i = 1; i < bars.length; i += 1) {
    const prev = bars[i - 1];
    const curr = bars[i];
    if (curr.low > prev.high) {
      let gapLow = prev.high;
      let gapHigh = curr.low;
      let filled = false;
      for (let j = i + 1; j < bars.length; j += 1) {
        if (bars[j].low <= gapLow) {
          filled = true;
          break;
        }
        if (bars[j].low < gapHigh) {
          gapHigh = bars[j].low;
        }
      }
      if (!filled && gapHigh > gapLow) {
        gaps.push({
          timestamp: curr.timestamp,
          endTimestamp: bars[bars.length - 1].timestamp,
          direction: "up",
          low: gapLow,
          high: gapHigh,
        });
      }
    } else if (curr.high < prev.low) {
      let gapLow = curr.high;
      let gapHigh = prev.low;
      let filled = false;
      for (let j = i + 1; j < bars.length; j += 1) {
        if (bars[j].high >= gapHigh) {
          filled = true;
          break;
        }
        if (bars[j].high > gapLow) {
          gapLow = bars[j].high;
        }
      }
      if (!filled && gapHigh > gapLow) {
        gaps.push({
          timestamp: curr.timestamp,
          endTimestamp: bars[bars.length - 1].timestamp,
          direction: "down",
          low: gapLow,
          high: gapHigh,
        });
      }
    }
  }

  const recentGaps = gaps.slice(-6);
  for (const gap of recentGaps) {
    chart.createOverlay({
      name: "priceGap",
      groupId: PRICE_GAP_GROUP_ID,
      paneId: "candle_pane",
      zLevel: -1,
      lock: true,
      points: [
        { timestamp: gap.timestamp, value: gap.high },
        { timestamp: gap.endTimestamp, value: gap.low },
      ],
      extendData: {
        direction: gap.direction,
        low: gap.low,
        high: gap.high,
      },
    } as OverlayCreate);
  }
}

const trendTurnMarkerOverlay: OverlayTemplate<TurningPointMarkerData> = {
  name: "trendTurnMarker",
  totalStep: 1,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ overlay, coordinates }) => {
    const coordinate = coordinates[0];
    const data = overlay.extendData as TurningPointMarkerData;
    const isHigh = data.kind === "high";
    const theme = getTurningPointTheme(data.kind);
    const width = Math.max(48, data.label.length * 11 + 16);
    const height = 22;
    const y = coordinate.y + (isHigh ? -34 : 12);
    const triangleWidth = 12;
    const triangleHeight = 8;
    const triangleY = isHigh ? coordinate.y - 13 : coordinate.y + 13;

    return [
      {
        type: "polygon",
        attrs: {
          coordinates: isHigh
            ? [
                { x: coordinate.x - triangleWidth / 2, y: triangleY },
                { x: coordinate.x + triangleWidth / 2, y: triangleY },
                { x: coordinate.x, y: triangleY + triangleHeight },
              ]
            : [
                { x: coordinate.x, y: triangleY - triangleHeight },
                { x: coordinate.x - triangleWidth / 2, y: triangleY },
                { x: coordinate.x + triangleWidth / 2, y: triangleY },
              ],
        },
        styles: {
          style: "fill",
          color: theme.borderColor,
        },
        ignoreEvent: true,
      },
      {
        type: "rect",
        attrs: {
          x: coordinate.x - width / 2,
          y,
          width,
          height,
        },
        styles: {
          style: "fill",
          color: theme.backgroundColor,
          borderColor: theme.borderColor,
          borderSize: 1,
          borderRadius: 6,
        },
        ignoreEvent: true,
      },
      {
        type: "text",
        attrs: {
          x: coordinate.x,
          y: y + height / 2,
          text: data.label,
          align: "center",
          baseline: "middle",
        },
        styles: {
          // 注意：KLineCharts 的 text 图形默认自带蓝色 backgroundColor/borderColor。
          // 这里必须显式清掉，否则会看到一层蓝色框包住“高点/低点”。
          color: theme.textColor,
          size: 11,
          weight: "600",
          backgroundColor: "transparent",
          borderColor: "transparent",
          borderSize: 0,
          borderRadius: 0,
          paddingLeft: 0,
          paddingRight: 0,
          paddingTop: 0,
          paddingBottom: 0,
        },
        ignoreEvent: true,
      },
    ];
  },
};

registerOverlay(trendTurnMarkerOverlay);

const dailyTrendSegmentOverlay: OverlayTemplate<DailyTrendSegmentOverlayData> = {
  name: "dailyTrendSegment",
  totalStep: 2,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    const first = coordinates[0];
    const second = coordinates[1];
    if (!first || !second) return [];
    const left = Math.min(first.x, second.x);
    const width = Math.max(1, Math.abs(second.x - first.x));
    const isUp = overlay.extendData.direction === "up";
    const color = isUp ? "rgba(242, 54, 69, 0.12)" : "rgba(8, 153, 129, 0.12)";
    const borderColor = isUp ? "rgba(242, 54, 69, 0.42)" : "rgba(8, 153, 129, 0.42)";
    const intervalDays = Math.max(
      1,
      Math.round(Number(overlay.extendData.intervalDays) || 1),
    );
    const centerX = left + width / 2;
    const topY = 16;
    return [
      {
        type: "rect",
        attrs: { x: left, y: 0, width, height: bounding.height },
        styles: { style: "fill", color },
        ignoreEvent: true,
      },
      {
        type: "line",
        attrs: { coordinates: [{ x: left, y: 0 }, { x: left, y: bounding.height }] },
        styles: { color: borderColor, size: 1, style: "dashed", dashedValue: [3, 3] },
        ignoreEvent: true,
      },
      {
        type: "line",
        attrs: { coordinates: [{ x: left + width, y: 0 }, { x: left + width, y: bounding.height }] },
        styles: { color: borderColor, size: 1, style: "dashed", dashedValue: [3, 3] },
        ignoreEvent: true,
      },
      {
        type: "line",
        attrs: {
          coordinates: [
            { x: left + 6, y: topY },
            { x: left + width - 6, y: topY },
          ],
        },
        styles: {
          color: "rgba(15, 23, 42, 0.82)",
          size: 1,
          style: "dashed",
          dashedValue: [6, 4],
        },
        ignoreEvent: true,
      },
      {
        type: "text",
        attrs: {
          x: centerX,
          y: topY,
          text: `${intervalDays}`,
          align: "center",
          baseline: "middle",
        },
        styles: {
          color: "#111827",
          size: 11,
          weight: "600",
          backgroundColor: "rgba(255,255,255,0.92)",
          borderColor: "transparent",
          borderSize: 0,
          borderRadius: 2,
          paddingLeft: 4,
          paddingRight: 4,
          paddingTop: 1,
          paddingBottom: 1,
        },
        ignoreEvent: true,
      },
    ];
  },
};

registerOverlay(dailyTrendSegmentOverlay);

const gannProjectionLineOverlay: OverlayTemplate<ProjectionLineData> = {
  name: "gannProjectionLine",
  totalStep: 1,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    const coordinate = coordinates[0];
    const isMain = overlay.extendData.kind === "main";
    const color = isMain ? "#1677ff" : "#fa8c16";
    return [
      {
        type: "line",
        attrs: {
          coordinates: [
            { x: 0, y: coordinate.y },
            { x: bounding.width, y: coordinate.y },
          ],
        },
        styles: {
          color,
          size: 2,
          style: "dashed",
          dashedValue: isMain ? [6, 4] : [3, 4],
        },
        ignoreEvent: true,
      },
      {
        type: "text",
        attrs: {
          x: 8,
          y: coordinate.y - 8,
          text: overlay.extendData.label,
          align: "left",
          baseline: "bottom",
        },
        styles: {
          color,
          size: 14,
          weight: "600",
          backgroundColor: "rgba(255,255,255,0.88)",
          borderRadius: 4,
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 2,
          paddingBottom: 2,
        },
        ignoreEvent: true,
      },
    ];
  },
};

registerOverlay(gannProjectionLineOverlay);

const ntpSignalOverlay: OverlayTemplate<NtpSignalData> = {
  name: "ntpSignal",
  totalStep: 1,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    const coordinate = coordinates[0];
    if (!coordinate || coordinate.x < 0 || coordinate.x > bounding.width) {
      return [];
    }
    const data = overlay.extendData as NtpSignalData;
    const isBuy = data.side === "buy";
    const isDark = activeChartThemeMode === "dark";
    const backgroundColor = isBuy
      ? isDark
        ? "rgba(16, 185, 129, 0.24)"
        : "rgba(8, 153, 129, 0.14)"
      : isDark
        ? "rgba(242, 54, 69, 0.24)"
        : "rgba(242, 54, 69, 0.14)";
    const borderColor = isBuy
      ? isDark
        ? "rgba(52, 211, 153, 0.85)"
        : "rgba(8, 153, 129, 0.72)"
      : isDark
        ? "rgba(255, 107, 120, 0.85)"
        : "rgba(242, 54, 69, 0.72)";
    const textColor = isBuy
      ? isDark
        ? "#6ee7b7"
        : "#065f46"
      : isDark
        ? "#ff9aa2"
        : "#991b1b";
    const labelY = coordinate.y + (isBuy ? 38 + data.slot * 24 : -38 - data.slot * 24);
    const arrowBaseY = coordinate.y + (isBuy ? 10 : -10);
    const arrowWingY = coordinate.y + (isBuy ? 18 : -18);

    return [
      {
        type: "line",
        attrs: {
          coordinates: [
            { x: coordinate.x, y: labelY + (isBuy ? -12 : 12) },
            { x: coordinate.x, y: arrowBaseY },
          ],
        },
        styles: {
          color: borderColor,
          size: 2,
          style: "solid",
        },
        ignoreEvent: true,
      },
      {
        type: "polygon",
        attrs: {
          coordinates: isBuy
            ? [
                { x: coordinate.x, y: coordinate.y },
                { x: coordinate.x - 6, y: arrowWingY },
                { x: coordinate.x + 6, y: arrowWingY },
              ]
            : [
                { x: coordinate.x, y: coordinate.y },
                { x: coordinate.x - 6, y: arrowWingY },
                { x: coordinate.x + 6, y: arrowWingY },
              ],
        },
        styles: {
          style: "fill",
          color: borderColor,
        },
        ignoreEvent: true,
      },
      {
        type: "text",
        attrs: {
          x: coordinate.x,
          y: labelY,
          text: data.text,
          align: "center",
          baseline: "middle",
        },
        styles: {
          color: textColor,
          size: 12,
          weight: "700",
          backgroundColor,
          borderColor,
          borderSize: 1,
          borderRadius: 6,
          paddingLeft: 6,
          paddingRight: 6,
          paddingTop: 3,
          paddingBottom: 3,
        },
        ignoreEvent: true,
      },
    ];
  },
};

registerOverlay(ntpSignalOverlay);

const lmacdSignalOverlay: OverlayTemplate<LmacdSignalData> = {
  name: "lmacdSignal",
  totalStep: 1,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    const coordinate = coordinates[0];
    if (!coordinate || coordinate.x < 0 || coordinate.x > bounding.width) {
      return [];
    }
    const data = overlay.extendData as LmacdSignalData;
    const isDark = activeChartThemeMode === "dark";
    const isBottom =
      data.kind === "bottomBuy" ||
      data.kind === "bullishDivergence" ||
      data.kind === "bottomDisappear";
    const isDivergence =
      data.kind === "bullishDivergence" || data.kind === "bearishDivergence";
    const isDisappear =
      data.kind === "bottomDisappear" || data.kind === "topDisappear";
    const theme = isDisappear
      ? {
          color: isDark ? "#86efac" : "#166534",
          backgroundColor: isDark ? "rgba(34, 197, 94, 0.22)" : "rgba(34, 197, 94, 0.14)",
          borderColor: isDark ? "rgba(74, 222, 128, 0.85)" : "rgba(34, 197, 94, 0.72)",
        }
      : isDivergence
      ? {
          color: isDark ? "#d8b4fe" : "#6b21a8",
          backgroundColor: isDark ? "rgba(168, 85, 247, 0.24)" : "rgba(147, 51, 234, 0.14)",
          borderColor: isDark ? "rgba(192, 132, 252, 0.85)" : "rgba(147, 51, 234, 0.72)",
        }
      : isBottom
        ? {
            color: isDark ? "#6ee7b7" : "#065f46",
            backgroundColor: isDark ? "rgba(16, 185, 129, 0.24)" : "rgba(8, 153, 129, 0.14)",
            borderColor: isDark ? "rgba(52, 211, 153, 0.85)" : "rgba(8, 153, 129, 0.72)",
          }
        : {
            color: isDark ? "#ff9aa2" : "#991b1b",
            backgroundColor: isDark ? "rgba(242, 54, 69, 0.24)" : "rgba(242, 54, 69, 0.14)",
            borderColor: isDark ? "rgba(255, 107, 120, 0.85)" : "rgba(242, 54, 69, 0.72)",
          };
    const labelY = Math.max(12, Math.min(bounding.height - 12,
      coordinate.y + (isBottom ? 16 + data.slot * 16 : -16 - data.slot * 16)));
    const halfWidth = Math.min(bounding.width / 2, data.text.length * 5 + 5);
    const labelX = Math.max(halfWidth, Math.min(bounding.width - halfWidth, coordinate.x));

    return [
      {
        type: "line",
        attrs: {
          coordinates: [
            { x: coordinate.x, y: coordinate.y },
            { x: labelX, y: labelY },
          ],
        },
        styles: {
          color: theme.borderColor,
          size: 1,
          style: "dashed",
          dashedValue: [3, 3],
        },
        ignoreEvent: true,
      },
      {
        type: "text",
        attrs: {
          x: labelX,
          y: labelY,
          text: data.text,
          align: "center",
          baseline: "middle",
        },
        styles: {
          color: theme.color,
          size: 10,
          weight: "500",
          backgroundColor: theme.backgroundColor,
          borderColor: theme.borderColor,
          borderSize: 1,
          borderRadius: 2,
          paddingLeft: 3,
          paddingRight: 3,
          paddingTop: 1,
          paddingBottom: 1,
        },
        ignoreEvent: true,
      },
    ];
  },
};

registerOverlay(lmacdSignalOverlay);

const lmacdIndicator: IndicatorTemplate<LmacdData, number> = {
  name: "LMACD",
  shortName: "LMACD",
  calcParams: [12, 26, 9],
  figures: [
    { key: "diff", title: "DIFF: ", type: "line" },
    { key: "dea", title: "DEA: ", type: "line" },
    {
      key: "macd",
      title: "MACD: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data, defaultStyles }) => {
        const currentMacd = data.current?.macd ?? 0;
        const prevMacd = data.prev?.macd ?? currentMacd;
        const fallbackBars = defaultStyles?.bars ?? [];
        const upColor = fallbackBars[0]?.upColor ?? "#f23645";
        const downColor = fallbackBars[0]?.downColor ?? "#089981";
        const noChangeColor = fallbackBars[0]?.noChangeColor ?? "#888888";
        const color =
          currentMacd > 0 ? upColor : currentMacd < 0 ? downColor : noChangeColor;

        return {
          color,
          borderColor: color,
          style: prevMacd < currentMacd ? "stroke" : "fill",
        };
      },
    },
  ],
  calc: (dataList) =>
    dataList.map((bar) =>
      (bar as BackendKLineData).backendIndicators?.lmacd ?? {},
    ),
};

registerIndicator(lmacdIndicator);

function KLineChartPage({ version = 1 }: { version?: 1 | 2 }) {
  const [messageApi, contextHolder] = message.useMessage();
  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const marketBarsRef = useRef<KLineData[]>([]);
  const turningPointsRef = useRef<TurningPoint[]>([]);
  const dailyTrendSegmentsRef = useRef<DailyTrendSegment[]>([]);
  const showTurningPointsRef = useRef(false);
  const showDailyTrendSegmentsRef = useRef(false);
  const initialTurningThreshold = useMemo(() => readStoredTurningThreshold(), []);
  const turningThresholdRef = useRef(initialTurningThreshold);
  const projectionRef = useRef<GannProjectionPayload | null>(null);
  const projectionLineVisibleRef = useRef({ main: true, cross: false });
  const paneIndicatorsRef = useRef<string[]>(defaultPaneIndicators);
  const mainIndicatorRef = useRef("MA");
  const [activeSymbol, setActiveSymbol] = useState<WatchSymbol>(() => ({
    ...defaultSymbol,
    ticker: readKLineActiveSymbol()?.ticker ?? defaultSymbol.ticker,
    name: readKLineActiveSymbol()?.ticker && readKLineActiveSymbol()?.ticker !== defaultSymbol.ticker ? '' : defaultSymbol.name,
  }));
  const initialChartSymbolRef = useRef<WatchSymbol | null>(null);
  const [watchSymbols, setWatchSymbols] =
    useState<WatchSymbol[]>([]);
  const [watchlistLoading, setWatchlistLoading] = useState(false);
  const [watchlistError, setWatchlistError] = useState<string | null>(null);
  const [watchlistUpdating, setWatchlistUpdating] = useState(false);
  const [addingWatchSymbol, setAddingWatchSymbol] = useState<string | null>(null);
  const [securitySearchOpen, setSecuritySearchOpen] = useState(false);
  const [securitySearchKeyword, setSecuritySearchKeyword] = useState("");
  const [securitySearchResults, setSecuritySearchResults] = useState<
    SecuritySearchResult[]
  >([]);
  const [securitySearchLoading, setSecuritySearchLoading] = useState(false);
  const [periodValue, setPeriodValue] = useState("1d");
  const [mainIndicator, setMainIndicator] = useState("MA");
  const [selectedPaneIndicators, setSelectedPaneIndicators] =
    useState<string[]>(['VOL', 'LMACD', NTP_INDICATOR]);
  const [drawingTool, setDrawingTool] = useState<string | null>(null);
  const [zoomEnabled, setZoomEnabled] = useState(true);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [showTools, setShowTools] = useState(true);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const autoRefreshEnabledRef = useRef(true);
  useEffect(() => {
    autoRefreshEnabledRef.current = autoRefreshEnabled;
  }, [autoRefreshEnabled]);
  const [watchlistCollapsed, setWatchlistCollapsed] = useState(false);
  const [mobileWatchlistOpen, setMobileWatchlistOpen] = useState(false);
  const [chartThemeMode, setChartThemeMode] = useState<ChartThemeMode>(() => {
    const initial = readStoredChartTheme();
    activeChartThemeMode = initial;
    return initial;
  });
  const [latestBarQuote, setLatestBarQuote] = useState<{
    close: number;
    change: number;
    changePct: number;
  } | null>(null);
  const [showTurningPoints, setShowTurningPoints] = useState(false);
  const [showDailyTrendSegments, setShowDailyTrendSegments] = useState(false);
  const [showGaps, setShowGaps] = useState(true);
  const showGapsRef = useRef(true);
  const [turningThreshold, setTurningThreshold] = useState(
    initialTurningThreshold,
  );
  const [showMainProjection, setShowMainProjection] = useState(true);
  const [showCrossProjection, setShowCrossProjection] = useState(true);
  const [selectedTurningPoint, setSelectedTurningPoint] =
    useState<TurningPointHover | null>(null);
  const [loadingCount, setLoadingCount] = useState(0);
  const [loadingText, setLoadingText] = useState("正在加载 K 线数据");
  const [adjustType, setAdjustType] = useState<AdjustType>(1);
  const adjustTypeRef = useRef<AdjustType>(1);
  const adjustEffectReadyRef = useRef(false);
  const periodEffectReadyRef = useRef(false);
  const historyLoadTimerRef = useRef<ReturnType<
    typeof window.setTimeout
  > | null>(null);

  const activePeriod = useMemo(
    () =>
      periodOptions.find((item) => item.value === periodValue) ??
      periodOptions.find((item) => item.value === "1d") ??
      periodOptions[0],
    [periodValue],
  );
  const initialChartPeriodRef = useRef<Period | null>(null);

  if (initialChartSymbolRef.current === null) {
    initialChartSymbolRef.current = activeSymbol;
  }

  if (initialChartPeriodRef.current === null) {
    initialChartPeriodRef.current = activePeriod.period;
  }

  const loadWatchSymbols = async (options?: { preserveActive?: boolean }) => {
    const cached = readCachedWatchSymbols();
    if (cached.length > 0 && watchSymbols.length === 0) {
      setWatchSymbols(cached);
      setActiveSymbol((current) => {
        const storedTicker = readKLineActiveSymbol()?.ticker;
        const preferredTicker = options?.preserveActive
          ? current.ticker
          : storedTicker ?? current.ticker;
        const matched = cached.find((item) => item.ticker === preferredTicker);
        return matched ?? cached[0];
      });
    } else if (cached.length === 0) {
      setWatchlistLoading(true);
    }
    setWatchlistError(null);
    try {
      const stocks = await fetchWatchSymbols();
      if (stocks.length > 0) {
        saveCachedWatchSymbols(stocks);
        setWatchSymbols(stocks);
        setActiveSymbol((current) => {
          const storedTicker = readKLineActiveSymbol()?.ticker;
          const preferredTicker = options?.preserveActive
            ? current.ticker
            : storedTicker ?? current.ticker;
          const matched = stocks.find((item) => item.ticker === preferredTicker);
          return matched ?? stocks[0];
        });
      } else {
        setWatchSymbols([]);
      }
      return stocks;
    } catch (error) {
      console.warn("Stock list api fallback", error);
      if (cached.length === 0) {
        setWatchlistError("自选股接口加载失败");
        setWatchSymbols([]);
      }
      throw error;
    } finally {
      setWatchlistLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadStocks = async () => {
      try {
        const stocks = await loadWatchSymbols();
        if (cancelled) return;
        if (stocks.length === 0) setWatchSymbols([]);
      } catch {
        if (!cancelled) {
          setWatchSymbols([]);
        }
      }
    };

    void loadStocks();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSearchSecurities = async (rawKeyword?: string) => {
    const keyword = (rawKeyword ?? securitySearchKeyword).trim();

    if (!keyword) {
      messageApi.warning("请输入代码或名称");
      return;
    }

    setSecuritySearchKeyword(keyword);
    setSecuritySearchLoading(true);
    try {
      const results = await searchSecurities(keyword);
      setSecuritySearchResults(results);
      if (results.length === 0) {
        messageApi.info("没有找到匹配标的");
      }
    } catch (error) {
      console.warn("Security search failed", error);
      messageApi.error(getErrorMessage(error, "搜索标的失败"));
    } finally {
      setSecuritySearchLoading(false);
    }
  };

  const handleOpenSecuritySearch = () => {
    setSecuritySearchOpen(true);
    setSecuritySearchResults([]);
    setSecuritySearchKeyword("");
  };

  const handleAddWatchSymbol = async (rawSymbol: string) => {
    const symbol = normalizeTickerInput(rawSymbol);

    if (!symbol) return;

    setAddingWatchSymbol(symbol);
    try {
      await updateWatchlistSymbol({
        symbol,
        mode: "add",
        groupId: activeSymbol.groupId ?? watchSymbols[0]?.groupId ?? null,
      });
      messageApi.success(`已添加 ${symbol}`);
      const stocks = await loadWatchSymbols({ preserveActive: true });
      const added = stocks.find((item) => item.ticker === symbol);
      if (added) setActiveSymbol(added);
    } catch (error) {
      console.warn("Add watchlist symbol failed", error);
      messageApi.error(getErrorMessage(error, "添加自选股失败"));
    } finally {
      setAddingWatchSymbol(null);
    }
  };

  const handleAddSearchResult = async (item: SecuritySearchResult) => {
    await handleAddWatchSymbol(item.symbol || item.ticker || "");
  };

  const handleRemoveWatchSymbol = async (symbol: WatchSymbol) => {
    if (symbol.isSignalGroup) {
      messageApi.info("收盘扫描分组由系统自动维护，不能手动删除");
      return;
    }
    setWatchlistUpdating(true);
    try {
      await updateWatchlistSymbol({
        symbol: symbol.ticker,
        mode: "remove",
        groupId: symbol.groupId ?? activeSymbol.groupId ?? null,
      });
      messageApi.success(`已删除 ${symbol.ticker}`);
      const stocks = await loadWatchSymbols({ preserveActive: true });
      if (activeSymbol.ticker === symbol.ticker && stocks.length > 0) {
        setActiveSymbol(stocks[0]);
      }
    } catch (error) {
      console.warn("Remove watchlist symbol failed", error);
      messageApi.error(getErrorMessage(error, "删除自选股失败"));
    } finally {
      setWatchlistUpdating(false);
    }
  };

  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return;

    const chart = init(host, {
      layout: version === 2 ? [
        { type: 'candle', options: { id: 'candle_pane', minHeight: 220 } },
        { type: 'xAxis' },
      ] : [
        { type: "candle", options: { id: "candle_pane" } },
        {
          type: "indicator",
          content: ["VOL"],
          options: { id: INDICATOR_PANE_ID, height: 116, minHeight: 80 },
        },
        { type: "xAxis" },
      ],
      styles: getChartStyles(activeChartThemeMode, version),
    });

    if (!chart) return;
    chartRef.current = chart;
    chart.setBarSpace(host.clientWidth < 768 ? 4.5 : 5.5);
    const activeSockets = new Map<
      string,
      {
        socket: WebSocket | null;
        pingTimer: number | null;
        reconnectTimer: number | null;
        disposed: boolean;
      }
    >();

    const closeWsEntry = (key: string) => {
      const entry = activeSockets.get(key);
      if (!entry) return;
      entry.disposed = true;
      if (entry.pingTimer !== null) window.clearInterval(entry.pingTimer);
      if (entry.reconnectTimer !== null) window.clearTimeout(entry.reconnectTimer);
      entry.socket?.close();
      activeSockets.delete(key);
    };
    chart.setDataLoader({
      subscribeBar: ({ symbol: currentSymbol, period, callback }) => {
        const ticker = currentSymbol.ticker;
        const apiPeriod = periodToApiPeriod(period);
        if (!ticker || !apiPeriod) return;
        const key = `${ticker}|${apiPeriod}`;
        closeWsEntry(key);

        const entry = {
          socket: null as WebSocket | null,
          pingTimer: null as number | null,
          reconnectTimer: null as number | null,
          disposed: false,
        };
        activeSockets.set(key, entry);

        let attempt = 0;
        const connect = () => {
          if (entry.disposed) return;
          const isUsIntraday =
            ticker.toUpperCase().endsWith(".US") &&
            (period.type === "minute" || period.type === "hour");
          const wsUrl = `${WS_KLINE_BASE}/${encodeURIComponent(apiPeriod)}/${encodeURIComponent(ticker)}?count=${INIT_KLINE_REQUEST_COUNT}${isUsIntraday ? "&tradeSession=all" : ""}`;
          try {
            entry.socket = new WebSocket(wsUrl);
          } catch {
            return;
          }

          entry.socket.onopen = () => {
            attempt = 0;
            if (entry.pingTimer !== null) window.clearInterval(entry.pingTimer);
            entry.pingTimer = window.setInterval(() => {
              if (entry.socket?.readyState === WebSocket.OPEN) {
                entry.socket.send("ping");
              }
            }, 25_000);
          };

          let lastEmitAt = 0;
          entry.socket.onmessage = (event) => {
            if (entry.disposed || !autoRefreshEnabledRef.current) return;
            try {
              const msg = JSON.parse(String(event.data || "{}"));
              if (msg?.type !== "candlestick") return;
              const rawBar = msg?.data?.candlestick;
              if (!rawBar) return;
              const bar = normalizeApiBar(rawBar as Record<string, unknown>, {
                ntpSignals: new Map(),
                lmacdValues: new Map(),
                lmacdSignals: new Map(),
              });
              if (!bar) return;

              const existing = marketBarsRef.current;
              const last = existing.at(-1);
              if (last && bar.timestamp < last.timestamp) return;

              const isSameBar = Boolean(last && last.timestamp === bar.timestamp);
              const periodStepMs =
                period.type === "minute"
                  ? period.span * 60_000
                  : period.type === "hour"
                    ? period.span * 3_600_000
                    : null;
              if (
                !isSameBar &&
                last &&
                periodStepMs !== null &&
                bar.timestamp - last.timestamp > periodStepMs * 1.5
              ) {
                // Gap detected (e.g. realtime was toggled on after idle minutes); reload full tail.
                chart.resetData();
                return;
              }
              const lastBackend = last as BackendKLineData | undefined;
              const mergedBar: BackendKLineData = isSameBar && lastBackend
                ? { ...lastBackend, ...bar, backendIndicators: lastBackend.backendIndicators }
                : bar;

              if (isSameBar) {
                existing[existing.length - 1] = mergedBar;
              } else {
                existing.push(mergedBar);
              }

              const now = Date.now();
              if (isSameBar && now - lastEmitAt < 250) return;
              lastEmitAt = now;

              callback(mergedBar);
              const prevBar = existing.at(-2);
              const refClose = prevBar?.close ?? mergedBar.open;
              const change = mergedBar.close - refClose;
              const changePct = refClose > 0 ? (change / refClose) * 100 : 0;
              setLatestBarQuote({ close: mergedBar.close, change, changePct });

              const cacheKey = getInitCacheKey(ticker, apiPeriod, adjustTypeRef.current);
              const cached = marketRequestCache.get(cacheKey);
              if (cached) {
                cached.data = { ...cached.data, bars: [...existing] };
                cached.expiresAt = Date.now() + MARKET_REQUEST_CACHE_MS;
              }
            } catch {
              // ignore malformed frames
            }
          };

          entry.socket.onclose = () => {
            if (entry.pingTimer !== null) {
              window.clearInterval(entry.pingTimer);
              entry.pingTimer = null;
            }
            if (entry.disposed) return;
            const delay = Math.min(15_000, 3_000 * Math.pow(2, attempt));
            attempt += 1;
            entry.reconnectTimer = window.setTimeout(connect, delay);
          };

          entry.socket.onerror = () => {
            entry.socket?.close();
          };
        };

        connect();
      },
      unsubscribeBar: ({ symbol: currentSymbol, period }) => {
        const key = `${currentSymbol.ticker}|${periodToApiPeriod(period)}`;
        closeWsEntry(key);
      },
      getBars: async ({
        type,
        timestamp,
        symbol: currentSymbol,
        period,
        callback,
      }) => {
        const load = async () => {
          setLoadingText(
            type === "forward" ? "正在加载更早 K 线" : "正在加载 K 线数据",
          );
          setLoadingCount((count) => count + 1);
          try {
            const { bars, more } = await fetchMarketBars(
              currentSymbol.ticker,
              period,
              type,
              timestamp,
              adjustTypeRef.current,
            );
            callback(bars, more);
            marketBarsRef.current = mergeMarketBars(
              marketBarsRef.current,
              bars,
              type,
            );
            const lastBar = marketBarsRef.current.at(-1);
            const prevBar = marketBarsRef.current.at(-2);
            if (lastBar) {
              const refClose = prevBar?.close ?? lastBar.open;
              const change = lastBar.close - refClose;
              const changePct = refClose > 0 ? (change / refClose) * 100 : 0;
              setLatestBarQuote({ close: lastBar.close, change, changePct });
            } else {
              setLatestBarQuote(null);
            }
            if (period.type === "day") {
              dailyTrendSegmentsRef.current = buildDailyTrendSegments(
                marketBarsRef.current,
              );
              saveGannTrendSegments(
                dailyTrendSegmentsRef.current,
                currentSymbol.ticker,
                String(currentSymbol.name ?? currentSymbol.ticker),
              );
              renderDailyTrendSegments(
                chart,
                dailyTrendSegmentsRef.current,
                showDailyTrendSegmentsRef.current,
              );
            } else {
              dailyTrendSegmentsRef.current = [];
              chart.removeOverlay({ groupId: DAILY_TREND_GROUP_ID });
            }
            turningPointsRef.current = renderTrendTurningPoints(
              chart,
              marketBarsRef.current,
              showTurningPointsRef.current,
              turningThresholdRef.current,
            );
            renderDailyTrendSegments(
              chart,
              dailyTrendSegmentsRef.current,
              showDailyTrendSegmentsRef.current,
            );
            renderNtpSignalOverlays(
              chart,
              marketBarsRef.current,
              paneIndicatorsRef.current.includes(NTP_INDICATOR),
            );
            renderLmacdSignalOverlays(
              chart,
              marketBarsRef.current,
              paneIndicatorsRef.current.includes("LMACD"),
            );
            renderOrbOverlays(
              chart,
              marketBarsRef.current,
              mainIndicatorRef.current === ORB_INDICATOR,
            );
            renderPriceGapOverlays(
              chart,
              marketBarsRef.current,
              showGapsRef.current,
            );
          } catch (error) {
            console.warn("K line api failed", error);
            if (type === "init") {
              marketBarsRef.current = [];
              turningPointsRef.current = [];
              setSelectedTurningPoint(null);
              chart.removeOverlay({ groupId: TREND_TURNING_GROUP_ID });
              chart.removeOverlay({ groupId: DAILY_TREND_GROUP_ID });
              chart.removeOverlay({ groupId: GANN_PROJECTION_GROUP_ID });
              chart.removeOverlay({ groupId: NTP_SIGNAL_GROUP_ID });
              chart.removeOverlay({ groupId: LMACD_SIGNAL_GROUP_ID });
              chart.removeOverlay({ groupId: ORB_OVERLAY_GROUP_ID });
              projectionRef.current = null;
            }
            callback([], {
              backward: false,
              forward: false,
            });
          } finally {
            setLoadingCount((count) => Math.max(0, count - 1));
          }
        };

        if (type === "forward") {
          if (historyLoadTimerRef.current !== null) {
            window.clearTimeout(historyLoadTimerRef.current);
          }
          historyLoadTimerRef.current = window.setTimeout(() => {
            historyLoadTimerRef.current = null;
            void load();
          }, HISTORY_LOAD_DEBOUNCE_MS);
          return;
        }

        await load();
      },
    });
    if (initialChartSymbolRef.current) chart.setSymbol(initialChartSymbolRef.current);
    if (initialChartPeriodRef.current) chart.setPeriod(initialChartPeriodRef.current);
    chart.createIndicator("MA", true, { id: "candle_pane" });
    chart.setMaxOffsetLeftDistance(MAX_SCROLL_DISTANCE);
    chart.setMaxOffsetRightDistance(KLINE_MAX_RIGHT_OFFSET);
    chart.setOffsetRightDistance(version === 2 ? 12 : KLINE_RIGHT_OFFSET);

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(host);

    return () => {
      if (historyLoadTimerRef.current !== null) {
        window.clearTimeout(historyLoadTimerRef.current);
      }
      for (const key of Array.from(activeSockets.keys())) {
        closeWsEntry(key);
      }
      observer.disconnect();
      dispose(chart);
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    saveKLineActiveSymbol(activeSymbol);
    marketBarsRef.current = [];
    dailyTrendSegmentsRef.current = [];
    turningPointsRef.current = [];
    setSelectedTurningPoint(null);
    chart.removeOverlay({ groupId: TREND_TURNING_GROUP_ID });
    chart.removeOverlay({ groupId: DAILY_TREND_GROUP_ID });
    chart.removeOverlay({ groupId: GANN_PROJECTION_GROUP_ID });
    chart.removeOverlay({ groupId: NTP_SIGNAL_GROUP_ID });
    chart.removeOverlay({ groupId: LMACD_SIGNAL_GROUP_ID });
    chart.removeOverlay({ groupId: ORB_OVERLAY_GROUP_ID });
    projectionRef.current = null;
    chart.setSymbol(activeSymbol);
    chart.resetData();
  }, [activeSymbol]);

  useEffect(() => {
    adjustTypeRef.current = adjustType;
    if (!adjustEffectReadyRef.current) {
      adjustEffectReadyRef.current = true;
      return;
    }
    marketBarsRef.current = [];
    dailyTrendSegmentsRef.current = [];
    turningPointsRef.current = [];
    setSelectedTurningPoint(null);
    chartRef.current?.removeOverlay({ groupId: TREND_TURNING_GROUP_ID });
    chartRef.current?.removeOverlay({ groupId: DAILY_TREND_GROUP_ID });
    chartRef.current?.removeOverlay({ groupId: GANN_PROJECTION_GROUP_ID });
    chartRef.current?.removeOverlay({ groupId: NTP_SIGNAL_GROUP_ID });
    chartRef.current?.removeOverlay({ groupId: LMACD_SIGNAL_GROUP_ID });
    chartRef.current?.removeOverlay({ groupId: ORB_OVERLAY_GROUP_ID });
    projectionRef.current = null;
    chartRef.current?.resetData();
  }, [adjustType]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (!periodEffectReadyRef.current) {
      periodEffectReadyRef.current = true;
      return;
    }
    if (periodValue === "intraday") {
      return;
    }
    marketBarsRef.current = [];
    dailyTrendSegmentsRef.current = [];
    turningPointsRef.current = [];
    setSelectedTurningPoint(null);
    chart.removeOverlay({ groupId: TREND_TURNING_GROUP_ID });
    chart.removeOverlay({ groupId: DAILY_TREND_GROUP_ID });
    chart.removeOverlay({ groupId: GANN_PROJECTION_GROUP_ID });
    chart.removeOverlay({ groupId: NTP_SIGNAL_GROUP_ID });
    chart.removeOverlay({ groupId: LMACD_SIGNAL_GROUP_ID });
    chart.removeOverlay({ groupId: ORB_OVERLAY_GROUP_ID });
    projectionRef.current = null;
    chart.setPeriod(activePeriod.period);
    chart.resetData();
    window.requestAnimationFrame(() => chart.resize());
  }, [activePeriod, periodValue]);

  useEffect(() => {
    showDailyTrendSegmentsRef.current = showDailyTrendSegments;
    renderDailyTrendSegments(
      chartRef.current,
      dailyTrendSegmentsRef.current,
      showDailyTrendSegments,
    );
  }, [showDailyTrendSegments]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    mainIndicatorRef.current = mainIndicator;
    chart.removeOverlay({ groupId: ORB_OVERLAY_GROUP_ID });
    mainIndicators.forEach((name) =>
      chart.removeIndicator({ name, paneId: "candle_pane" }),
    );
    if (mainIndicator === ORB_INDICATOR) {
      renderOrbOverlays(chart, marketBarsRef.current, true);
    } else {
      chart.createIndicator(mainIndicator, true, { id: "candle_pane" });
    }
  }, [mainIndicator]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    paneIndicatorsRef.current = selectedPaneIndicators;
    if (version === 2) chart.removeIndicator({ name: 'VOL', paneId: INDICATOR_PANE_ID });
    drawablePaneIndicators.forEach((name) =>
      chart.removeIndicator({ name, paneId: version === 2 && name !== 'LMACD' ? `v2_${name}` : INDICATOR_PANE_ID }),
    );
    selectedPaneIndicators
      .filter((name) => name !== NTP_INDICATOR)
      .forEach((name) => {
        chart.createIndicator(name, false, {
          id: version === 2 && name !== 'LMACD' ? `v2_${name}` : INDICATOR_PANE_ID,
          height: name === 'VOL' ? 84 : 124,
          minHeight: 56,
        });
      });
    if (version === 2) chart.setPaneOptions({ id: 'candle_pane', minHeight: 220 });
    renderNtpSignalOverlays(
      chart,
      marketBarsRef.current,
      selectedPaneIndicators.includes(NTP_INDICATOR),
    );
    renderLmacdSignalOverlays(
      chart,
      marketBarsRef.current,
      selectedPaneIndicators.includes("LMACD"),
    );
  }, [selectedPaneIndicators, version]);

  useEffect(() => {
    paneIndicatorsRef.current = selectedPaneIndicators;
  }, [selectedPaneIndicators]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setZoomEnabled(zoomEnabled);
  }, [zoomEnabled]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setScrollEnabled(scrollEnabled);
  }, [scrollEnabled]);

  useEffect(() => {
    const storedProjection = readGannProjectionResult();
    if (storedProjection) {
      projectionRef.current = storedProjection;
      renderGannProjectionLines(
        chartRef.current,
        storedProjection,
        projectionLineVisibleRef.current,
      );
    }

    const handleProjection = (event: Event) => {
      const detail = (event as CustomEvent<GannProjectionPayload>).detail;
      if (!detail) return;
      projectionRef.current = detail;
      renderGannProjectionLines(
        chartRef.current,
        detail,
        projectionLineVisibleRef.current,
      );
    };

    window.addEventListener(GANN_PROJECTION_EVENT, handleProjection);
    return () =>
      window.removeEventListener(GANN_PROJECTION_EVENT, handleProjection);
  }, []);

  useEffect(() => {
    const visible = {
      main: showMainProjection,
      cross: showCrossProjection,
    };
    projectionLineVisibleRef.current = visible;
    if (projectionRef.current) {
      renderGannProjectionLines(chartRef.current, projectionRef.current, visible);
    }
  }, [showMainProjection, showCrossProjection]);

  useEffect(() => {
    saveTurningThreshold(turningThreshold);
    showTurningPointsRef.current = showTurningPoints;
    turningThresholdRef.current = turningThreshold;
    const chart = chartRef.current;
    if (!chart) return;
    turningPointsRef.current = renderTrendTurningPoints(
      chart,
      marketBarsRef.current,
      showTurningPoints,
      turningThreshold,
    );
    setSelectedTurningPoint(null);
  }, [showTurningPoints, turningThreshold]);

  const createOverlay = (tool: DrawingTool) => {
    setDrawingTool(tool.overlay);
    chartRef.current?.createOverlay({
      name: tool.overlay,
      groupId: "drawing-tools",
      mode: "weak_magnet",
    });
  };

  const clearOverlays = () => {
    chartRef.current?.removeOverlay({ groupId: "drawing-tools" });
    setDrawingTool(null);
  };

  const updateSelectedTurningPointByClientPoint = (clientX: number, clientY: number) => {
    const chart = chartRef.current;
    const host = chartHostRef.current;
    if (!chart || !host || turningPointsRef.current.length === 0) {
      setSelectedTurningPoint(null);
      return;
    }

    const rect = host.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const match = findTurningPointByPixel(chart, turningPointsRef.current, x, y);

    if (match) {
      setSelectedTurningPoint(match);
      return;
    }

    setSelectedTurningPoint(null);
  };

  const handleChartClick = (event: React.MouseEvent<HTMLDivElement>) => {
    updateSelectedTurningPointByClientPoint(event.clientX, event.clientY);
  };

  const handleChartTouch = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0] ?? event.changedTouches[0];
    if (!touch) return;
    updateSelectedTurningPointByClientPoint(touch.clientX, touch.clientY);
  };

  const handleTrendSelect = (trend: Trend) => {
    if (!selectedTurningPoint) return;
    const turningDate = formatDateFromTimestamp(selectedTurningPoint.timestamp);
    const source = `${activeSymbol.ticker} ${
      selectedTurningPoint.kind === "high" ? "高点" : "低点"
    }${turningDate ? ` ${turningDate}` : ""}`;
    saveGannBridgeSelection({
      value: selectedTurningPoint.roundedValue,
      trend,
      source,
      symbol: activeSymbol.ticker,
      symbolName: activeSymbol.name,
      turningKind: selectedTurningPoint.kind,
      timestamp: selectedTurningPoint.timestamp,
      date: turningDate,
    });
    const projection = calculateGannProjectionFromPrice(
      selectedTurningPoint.roundedValue,
      trend,
      source,
    );
    projectionRef.current = projection as GannProjectionPayload;
    renderGannProjectionLines(
      chartRef.current,
      projection,
      projectionLineVisibleRef.current,
    );
    saveGannProjectionResult(projection);
    setSelectedTurningPoint(null);
  };

  useEffect(() => {
    const onPullRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ handled: boolean; promises: Promise<unknown>[] }>).detail
      if (!detail) return
      detail.handled = true
      marketRequestCache.clear();
      chartRef.current?.resetData();
      detail.promises.push(loadWatchSymbols({ preserveActive: true }).catch(() => {}));
    };
    window.addEventListener("gann:pull-refresh", onPullRefresh);
    return () => window.removeEventListener("gann:pull-refresh", onPullRefresh);
  }, []);

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  useEffect(() => {
    activeChartThemeMode = chartThemeMode;
    try {
      window.localStorage.setItem(CHART_THEME_STORAGE_KEY, chartThemeMode);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(
      new CustomEvent("gann:kline-theme-change", { detail: chartThemeMode }),
    );
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(getChartStyles(chartThemeMode, version));
    renderNtpSignalOverlays(
      chart,
      marketBarsRef.current,
      paneIndicatorsRef.current.includes(NTP_INDICATOR),
    );
    renderLmacdSignalOverlays(
      chart,
      marketBarsRef.current,
      paneIndicatorsRef.current.includes("LMACD"),
    );
    turningPointsRef.current = renderTrendTurningPoints(
      chart,
      marketBarsRef.current,
      showTurningPointsRef.current,
      turningThresholdRef.current,
    );
    renderPriceGapOverlays(chart, marketBarsRef.current, showGapsRef.current);
  }, [chartThemeMode, version]);

  useEffect(() => {
    showGapsRef.current = showGaps;
    renderPriceGapOverlays(chartRef.current, marketBarsRef.current, showGaps);
  }, [showGaps]);

  const togglePaneIndicator = (name: string) => {
    setSelectedPaneIndicators((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    );
  };

  const isDark = chartThemeMode === "dark";

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: isDark
          ? {
              colorBgContainer: "#12161f",
              colorBgElevated: "#1b2230",
              colorBorder: "#222a3a",
              colorPrimary: "#2f6bff",
              colorText: "#e5eaf3",
              colorTextSecondary: "#8b98b0",
            }
          : {
              colorBgContainer: "#ffffff",
              colorBgElevated: "#ffffff",
              colorBorder: "#e2e8f0",
              colorPrimary: "#2f6bff",
              colorText: "#0f172a",
              colorTextSecondary: "#64748b",
            },
      }}
    >
      <main
        style={{ colorScheme: isDark ? "dark" : "light" }}
        className={`fixed inset-0 h-dvh w-screen overflow-hidden pb-[calc(55px+max(0.625rem,env(safe-area-inset-bottom)))] ${
          isDark ? "bg-[#0b0e14] text-[#e5eaf3]" : "bg-[#f3f5f9] text-[#0f172a]"
        }`}
      >
        {contextHolder}
        <section
          className={`flex h-full min-h-0 gap-0 md:gap-2 md:p-2 ${
            isDark ? "bg-[#0b0e14]" : "bg-[#f3f5f9]"
          }`}
        >
          {/* Desktop & iPad: docked Futu-style left watchlist */}
          <div className="hidden h-full min-h-0 md:flex">
            <WatchlistCard
              symbols={watchSymbols}
              activeTicker={activeSymbol.ticker}
              loading={watchlistLoading}
              error={watchlistError}
              collapsed={watchlistCollapsed}
              isDark={isDark}
              onCollapsedChange={setWatchlistCollapsed}
              onOpenSearch={handleOpenSecuritySearch}
              onSelect={setActiveSymbol}
            />
          </div>

          {/* Mobile: slide-over watchlist drawer */}
          <Drawer
            title="自选股"
            placement="left"
            open={mobileWatchlistOpen}
            onClose={() => setMobileWatchlistOpen(false)}
            width="86%"
            styles={{
              body: { padding: 8, background: isDark ? "#12161f" : "#ffffff" },
              header: {
                background: isDark ? "#12161f" : "#ffffff",
                borderBottom: isDark ? "1px solid #222a3a" : "1px solid #e2e8f0",
              },
            }}
          >
            <WatchlistCard
              symbols={watchSymbols}
              activeTicker={activeSymbol.ticker}
              loading={watchlistLoading}
              error={watchlistError}
              collapsed={false}
              mobileDrawer
              isDark={isDark}
              onCollapsedChange={setWatchlistCollapsed}
              onOpenSearch={() => {
                setMobileWatchlistOpen(false);
                handleOpenSecuritySearch();
              }}
              onSelect={(sym) => {
                setActiveSymbol(sym);
                setMobileWatchlistOpen(false);
              }}
            />
          </Drawer>

          <section
            className={`flex min-w-0 flex-1 flex-col overflow-hidden md:rounded-lg md:border ${
              isDark
                ? "border-[#222a3a] bg-[#0e121a]"
                : "border-slate-200 bg-white"
            }`}
          >
            <TopToolbar
              symbol={activeSymbol}
              latestQuote={latestBarQuote}
              periodValue={periodValue}
              mainIndicator={mainIndicator}
              selectedPaneIndicators={selectedPaneIndicators}
              zoomEnabled={zoomEnabled}
              scrollEnabled={scrollEnabled}
              autoRefreshEnabled={autoRefreshEnabled}
              showTools={showTools}
              showTurningPoints={showTurningPoints}
              showDailyTrendSegments={showDailyTrendSegments}
              showGaps={showGaps}
              turningThreshold={turningThreshold}
              showMainProjection={showMainProjection}
              showCrossProjection={showCrossProjection}
              chartThemeMode={chartThemeMode}
              onChartThemeModeChange={setChartThemeMode}
              onPeriodChange={setPeriodValue}
              onMainIndicatorChange={setMainIndicator}
              onPaneIndicatorsChange={setSelectedPaneIndicators}
              onZoomEnabledChange={setZoomEnabled}
              onScrollEnabledChange={setScrollEnabled}
              onAutoRefreshEnabledChange={setAutoRefreshEnabled}
              onShowToolsChange={setShowTools}
              onShowTurningPointsChange={setShowTurningPoints}
              onShowDailyTrendSegmentsChange={setShowDailyTrendSegments}
              onShowGapsChange={setShowGaps}
              onTurningThresholdChange={setTurningThreshold}
              onShowMainProjectionChange={setShowMainProjection}
              onShowCrossProjectionChange={setShowCrossProjection}
              adjustType={adjustType}
              onAdjustTypeChange={setAdjustType}
              watchlistUpdating={watchlistUpdating}
              canRemoveSymbol={!activeSymbol.isSignalGroup}
              onRemoveSymbol={() => handleRemoveWatchSymbol(activeSymbol)}
              onOpenMobileWatchlist={() => setMobileWatchlistOpen(true)}
            />

            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Drawing toolbar only on iPad/Desktop */}
              <div className="hidden h-full md:flex">
                <LeftToolbar
                  visible={showTools}
                  activeTool={drawingTool}
                  isDark={isDark}
                  onToolSelect={createOverlay}
                  onClear={clearOverlays}
                />
              </div>
              <div
                className={`relative min-w-0 flex-1 ${isDark ? "bg-[#0e121a]" : "bg-white"}`}
                onClick={handleChartClick}
                onTouchStart={handleChartTouch}
                onTouchMove={handleChartTouch}
              >
                <div
                  ref={chartHostRef}
                  className={periodValue === "intraday" ? "hidden h-full w-full" : "h-full w-full"}
                />
                {periodValue === "intraday" && (
                  <IntradayChart
                    symbol={activeSymbol.ticker}
                    isDark={isDark}
                    autoRefresh={autoRefreshEnabled}
                    onQuoteUpdate={(q) =>
                      setLatestBarQuote({
                        close: q.price,
                        change: q.change,
                        changePct: q.changePercent,
                      })
                    }
                  />
                )}
                {periodValue !== "intraday" && selectedTurningPoint && (
                  <TurningPointActionPopup
                    point={selectedTurningPoint}
                    onClose={() => setSelectedTurningPoint(null)}
                    onTrendSelect={handleTrendSelect}
                  />
                )}
                {periodValue !== "intraday" && loadingCount > 0 && (
                  <div
                    className={`pointer-events-none absolute inset-0 z-10 grid place-items-center backdrop-blur-[1px] ${
                      isDark ? "bg-[#0b0e14]/45" : "bg-white/45"
                    }`}
                  >
                    <div
                      className={`rounded-lg border px-4 py-3 shadow-xl ${
                        isDark
                          ? "border-[#222a3a] bg-[#12161f]/95"
                          : "border-slate-200 bg-white/95"
                      }`}
                    >
                      <Spin tip={loadingText} />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Futu-style bottom quick indicator switcher bar */}
            <footer
              className={`flex h-8 shrink-0 items-center gap-2.5 overflow-x-auto border-t px-3 text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                isDark
                  ? "border-[#1c2333] bg-[#0e121a]"
                  : "border-slate-200 bg-white"
              }`}
            >
              {mainIndicators.map((name) => {
                const active = mainIndicator === name;
                return (
                  <button
                    key={`main-${name}`}
                    type="button"
                    onClick={() => setMainIndicator(name)}
                    className={`shrink-0 py-0.5 font-medium transition ${
                      active
                        ? isDark
                          ? "text-[#ff7a1a]"
                          : "text-[#2f6bff]"
                        : isDark
                          ? "text-[#7c889e] hover:text-[#e5eaf3]"
                          : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
              <span
                className={`h-3 w-px shrink-0 ${
                  isDark ? "bg-[#222a3a]" : "bg-slate-200"
                }`}
              />
              {paneIndicators.map((name) => {
                const active = selectedPaneIndicators.includes(name);
                return (
                  <button
                    key={`pane-${name}`}
                    type="button"
                    onClick={() => togglePaneIndicator(name)}
                    className={`shrink-0 py-0.5 font-medium transition ${
                      active
                        ? isDark
                          ? "text-[#ff7a1a]"
                          : "text-[#ea580c]"
                        : isDark
                          ? "text-[#7c889e] hover:text-[#e5eaf3]"
                          : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </footer>
          </section>
        </section>
        <SecuritySearchModal
          open={securitySearchOpen}
          keyword={securitySearchKeyword}
          results={securitySearchResults}
          loading={securitySearchLoading}
          addingSymbol={addingWatchSymbol}
          onKeywordChange={setSecuritySearchKeyword}
          onSearch={handleSearchSecurities}
          onAdd={handleAddSearchResult}
          onClose={() => setSecuritySearchOpen(false)}
        />
      </main>
    </ConfigProvider>
  );
}


function TurningPointActionPopup({
  point,
  onClose,
  onTrendSelect,
}: {
  point: TurningPointHover;
  onClose: () => void;
  onTrendSelect: (trend: Trend) => void;
}) {
  const title = point.kind === "high" ? "高点" : "低点";
  const theme = getTurningPointTheme(point.kind);
  const popupLeft = point.x + 18;
  const popupTop = Math.max(8, point.y - 36);

  return (
    <div
      className="absolute z-20 rounded-lg border border-[#2a3448] bg-[#161c28] px-3 py-2 text-[#e5eaf3] shadow-xl"
      style={{
        left: popupLeft,
        top: popupTop,
        boxShadow: theme.popupShadow,
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className="mb-2 flex items-center justify-between gap-3 text-xs font-medium"
        style={{ color: theme.textColor }}
      >
        <span>
          {title} {point.roundedValue}
        </span>
        <Button size="small" type="text" onClick={onClose}>
          ×
        </Button>
      </div>
      <div className="mb-2 text-xs text-[#8b98b0]">
        {formatDateFromTimestamp(point.timestamp)}
      </div>
      <Space size={6}>
        <Button
          size="small"
          type="primary"
          danger
          onClick={() => onTrendSelect("up")}
        >
          推上升
        </Button>
        <Button
          size="small"
          type="primary"
          className="!bg-[#00b87c]"
          onClick={() => onTrendSelect("down")}
        >
          推下降
        </Button>
      </Space>
    </div>
  );
}

function TopToolbar({
  symbol,
  latestQuote,
  periodValue,
  mainIndicator,
  selectedPaneIndicators,
  zoomEnabled,
  scrollEnabled,
  autoRefreshEnabled,
  showTools,
  showTurningPoints,
  showDailyTrendSegments,
  showGaps,
  turningThreshold,
  showMainProjection,
  showCrossProjection,
  chartThemeMode,
  onChartThemeModeChange,
  onPeriodChange,
  onMainIndicatorChange,
  onPaneIndicatorsChange,
  onZoomEnabledChange,
  onScrollEnabledChange,
  onAutoRefreshEnabledChange,
  onShowToolsChange,
  onShowTurningPointsChange,
  onShowDailyTrendSegmentsChange,
  onShowGapsChange,
  onTurningThresholdChange,
  onShowMainProjectionChange,
  onShowCrossProjectionChange,
  adjustType,
  onAdjustTypeChange,
  watchlistUpdating,
  canRemoveSymbol,
  onRemoveSymbol,
  onOpenMobileWatchlist,
}: {
  symbol: WatchSymbol;
  latestQuote: { close: number; change: number; changePct: number } | null;
  periodValue: string;
  mainIndicator: string;
  selectedPaneIndicators: string[];
  zoomEnabled: boolean;
  scrollEnabled: boolean;
  autoRefreshEnabled: boolean;
  showTools: boolean;
  showTurningPoints: boolean;
  showDailyTrendSegments: boolean;
  showGaps: boolean;
  turningThreshold: number;
  showMainProjection: boolean;
  showCrossProjection: boolean;
  chartThemeMode: ChartThemeMode;
  onChartThemeModeChange: (mode: ChartThemeMode) => void;
  onPeriodChange: (value: string) => void;
  onMainIndicatorChange: (value: string) => void;
  onPaneIndicatorsChange: (value: string[]) => void;
  onZoomEnabledChange: (value: boolean) => void;
  onScrollEnabledChange: (value: boolean) => void;
  onAutoRefreshEnabledChange: (value: boolean) => void;
  onShowToolsChange: (value: boolean) => void;
  onShowTurningPointsChange: (value: boolean) => void;
  onShowDailyTrendSegmentsChange: (value: boolean) => void;
  onShowGapsChange: (value: boolean) => void;
  onTurningThresholdChange: (value: number) => void;
  onShowMainProjectionChange: (value: boolean) => void;
  onShowCrossProjectionChange: (value: boolean) => void;
  adjustType: AdjustType;
  onAdjustTypeChange: (value: AdjustType) => void;
  watchlistUpdating: boolean;
  canRemoveSymbol: boolean;
  onRemoveSymbol: () => void;
  onOpenMobileWatchlist: () => void;
}) {
  const isDark = chartThemeMode === "dark";
  const shortTicker = symbol.ticker.replace(/\.(US|SH|SZ|HK)$/i, "");
  const isUp = (latestQuote?.change ?? 0) >= 0;
  const quoteColor = isUp ? "text-[#f23645]" : isDark ? "text-[#00b87c]" : "text-[#089981]";
  const settings = (
    <Space direction="vertical" size={12}>
      <SettingRow label="缩放">
        <Switch
          size="small"
          checked={zoomEnabled}
          onChange={onZoomEnabledChange}
        />
      </SettingRow>
      <SettingRow label="滚动">
        <Switch
          size="small"
          checked={scrollEnabled}
          onChange={onScrollEnabledChange}
        />
      </SettingRow>
      <SettingRow label="自动刷新">
        <Switch
          size="small"
          checked={autoRefreshEnabled}
          onChange={onAutoRefreshEnabledChange}
        />
      </SettingRow>
      <SettingRow label="左侧画线工具">
        <Switch size="small" checked={showTools} onChange={onShowToolsChange} />
      </SettingRow>
      <SettingRow label="跳空缺口">
        <Switch
          size="small"
          checked={showGaps}
          onChange={onShowGapsChange}
        />
      </SettingRow>
      <SettingRow label="转折点">
        <Switch
          size="small"
          checked={showTurningPoints}
          onChange={onShowTurningPointsChange}
        />
      </SettingRow>
      <SettingRow label="日线趋势分段">
        <Switch
          size="small"
          checked={showDailyTrendSegments}
          onChange={onShowDailyTrendSegmentsChange}
        />
      </SettingRow>
      <SettingRow label="主线">
        <Switch
          size="small"
          checked={showMainProjection}
          onChange={onShowMainProjectionChange}
        />
      </SettingRow>
      <SettingRow label="副线">
        <Switch
          size="small"
          checked={showCrossProjection}
          onChange={onShowCrossProjectionChange}
        />
      </SettingRow>
      <div className="min-w-[220px]">
        <div className="mb-2 flex items-center justify-between gap-4 text-sm text-[#94a3b8]">
          <span>转折阈值</span>
          <InputNumber
            size="small"
            min={0.5}
            max={8}
            step={0.1}
            value={turningThreshold}
            onChange={(value) => {
              if (typeof value === "number") {
                onTurningThresholdChange(normalizeTurningThreshold(value));
              }
            }}
          />
        </div>
        <Slider
          min={0.5}
          max={8}
          step={0.1}
          value={turningThreshold}
          onChange={(value) =>
            onTurningThresholdChange(normalizeTurningThreshold(value))
          }
        />
      </div>
    </Space>
  );

  return (
    <header
      className={`shrink-0 border-b ${
        isDark
          ? "border-[#222a3a] bg-[#12161f]"
          : "border-slate-200 bg-white"
      }`}
    >
      {/* Row 1: Futu-style Quote Header Bar */}
      <div
        className={`flex h-11 items-center justify-between gap-2 border-b px-2.5 md:px-3 ${
          isDark ? "border-[#1c2333]" : "border-slate-100"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Button
            size="small"
            type="text"
            className={`md:!hidden ${isDark ? "!text-[#cbd5e1]" : "!text-slate-700"}`}
            icon={<UnorderedListOutlined />}
            onClick={onOpenMobileWatchlist}
          />
          <button
            type="button"
            onClick={onOpenMobileWatchlist}
            className="flex min-w-0 items-baseline gap-2 text-left md:cursor-default"
          >
            <StockOutlined className="hidden text-[#2f6bff] md:inline" />
            <span
              className={`text-[15px] font-bold tracking-wide ${
                isDark ? "text-[#f1f5f9]" : "text-slate-900"
              }`}
            >
              {shortTicker}
            </span>
            {symbol.name && symbol.name !== symbol.ticker && (
              <span
                className={`hidden max-w-[160px] truncate text-xs sm:inline ${
                  isDark ? "text-[#8b98b0]" : "text-slate-500"
                }`}
              >
                {symbol.name}
              </span>
            )}
            <span
              className={`hidden rounded px-1.5 py-0.5 text-[10px] font-medium sm:inline-block ${
                isDark
                  ? "bg-[#1e2636] text-[#8b98b0]"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {symbol.market || "US"}
            </span>
          </button>

          {latestQuote && (
            <div className={`ml-2 flex shrink-0 items-baseline gap-1.5 font-mono tabular-nums ${quoteColor}`}>
              <span className="text-[14px] font-bold sm:text-[15px]">
                {latestQuote.close >= 100
                  ? latestQuote.close.toFixed(2)
                  : latestQuote.close.toFixed(3)}
              </span>
              <span className="hidden text-xs sm:inline">
                {isUp ? "+" : ""}
                {latestQuote.change.toFixed(2)}
              </span>
              <span className="text-[11px] font-medium sm:text-xs">
                {isUp ? "+" : ""}
                {latestQuote.changePct.toFixed(2)}%
              </span>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChartThemeModeChange(isDark ? "light" : "dark")}
            className={`rounded px-2 py-1 text-[11px] font-medium transition ${
              isDark
                ? "bg-[#1b2230] text-[#cbd5e1] hover:bg-[#242e42]"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {isDark ? "白色" : "暗黑"}
          </button>

          <Select
            size="small"
            value={adjustType}
            className="w-[74px]"
            variant="filled"
            options={adjustOptions}
            onChange={onAdjustTypeChange}
          />

          <div
            className={`hidden items-center gap-1.5 rounded px-2 py-0.5 lg:flex ${
              isDark ? "bg-[#181f2c]" : "bg-slate-100"
            }`}
          >
            <span className={`text-[11px] ${isDark ? "text-[#8b98b0]" : "text-slate-600"}`}>
              实时
            </span>
            <Switch
              size="small"
              checked={autoRefreshEnabled}
              onChange={onAutoRefreshEnabledChange}
            />
          </div>

          <Popover placement="bottomRight" trigger="click" content={settings}>
            <Button
              size="small"
              type="text"
              className={isDark ? "!text-[#94a3b8] hover:!text-white" : "!text-slate-600"}
              icon={<SettingOutlined />}
            >
              <span className="hidden sm:inline">设置</span>
            </Button>
          </Popover>

          {canRemoveSymbol && (
            <Tooltip title={`删除当前自选股 ${shortTicker}`}>
              <Button
                danger
                size="small"
                type="text"
                icon={<DeleteOutlined />}
                loading={watchlistUpdating}
                onClick={onRemoveSymbol}
              />
            </Tooltip>
          )}
        </div>
      </div>

      {/* Row 2: Futu-style Period Strip + Quick Indicators */}
      <div className="flex h-9 items-center justify-between gap-2 overflow-x-auto px-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:px-3">
        <div className="flex shrink-0 items-center gap-0.5">
          {periodOptions.map((item) => {
            const active = periodValue === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => onPeriodChange(item.value)}
                className={`shrink-0 rounded px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-[#2f6bff] text-white"
                    : isDark
                      ? "text-[#8b98b0] hover:bg-[#1b2230] hover:text-[#e5eaf3]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="hidden shrink-0 items-center gap-1.5 md:flex">
          <Dropdown
            trigger={["click"]}
            menu={{
              selectable: true,
              selectedKeys: [mainIndicator],
              items: mainIndicators.map((name) => ({ key: name, label: name })),
              onClick: ({ key }) => onMainIndicatorChange(key),
            }}
          >
            <Button
              size="small"
              type="text"
              className={
                isDark
                  ? "!text-xs !text-[#94a3b8] hover:!text-white"
                  : "!text-xs !text-slate-600"
              }
            >
              主图 {mainIndicator}
            </Button>
          </Dropdown>

          <Select
            mode="multiple"
            size="small"
            value={selectedPaneIndicators}
            className="min-w-[140px] max-w-[220px]"
            maxTagCount="responsive"
            placeholder="副图指标"
            options={paneIndicators.map((name) => ({ label: name, value: name }))}
            onChange={onPaneIndicatorsChange}
          />
        </div>
      </div>
    </header>
  );
}

type SidebarQuote = {
  symbol: string;
  price: number;
  previousClose: number;
};

type SidebarSortField = "default" | "price" | "changePct";
type SidebarSortDir = "desc" | "asc";

function formatSidebarPrice(price: number): string {
  if (!Number.isFinite(price)) return "—";
  if (price >= 1000) return price.toFixed(2);
  if (price < 1) return price.toFixed(3);
  return price.toFixed(3);
}

function WatchlistCard({
  symbols,
  activeTicker,
  loading,
  error,
  collapsed,
  mobileDrawer = false,
  isDark = true,
  onCollapsedChange,
  onOpenSearch,
  onSelect,
}: {
  symbols: WatchSymbol[];
  activeTicker: string;
  loading: boolean;
  error: string | null;
  collapsed: boolean;
  mobileDrawer?: boolean;
  isDark?: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onOpenSearch: () => void;
  onSelect: (symbol: WatchSymbol) => void;
}) {
  const [activeCategory, setActiveCategory] = useState("us");
  const [keyword, setKeyword] = useState("");
  const [showFilter, setShowFilter] = useState(false);
  const [quotes, setQuotes] = useState<Record<string, SidebarQuote>>({});
  const [monitoredSet, setMonitoredSet] = useState<Set<string>>(() => new Set());
  const [sortField, setSortField] = useState<SidebarSortField>("default");
  const [sortDir, setSortDir] = useState<SidebarSortDir>("desc");

  const visibleCategoryOptions = useMemo(
    () =>
      stockCategoryOptions.map((option) => ({
        ...option,
        count: symbols.filter((item) => item.category === option.value).length,
      })),
    [symbols],
  );
  const selectedCategory = visibleCategoryOptions.some(
    (option) => option.value === activeCategory,
  )
    ? activeCategory
    : visibleCategoryOptions[0]?.value || "us";
  const selectedCategoryObj =
    visibleCategoryOptions.find((o) => o.value === selectedCategory) ??
    visibleCategoryOptions[0];

  const visibleSymbols = useMemo(
    () => symbols.filter((item) => item.category === selectedCategory),
    [symbols, selectedCategory],
  );
  const visibleTickersKey = useMemo(
    () => visibleSymbols.map((s) => s.ticker).join(","),
    [visibleSymbols],
  );

  // Fetch monitored intraday signal symbols once for the orange bell indicator
  useEffect(() => {
    let cancelled = false;
    fetch("https://n1-longbridge.johnnywwy.com/api/intraday-signals/status", {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        const list = Array.isArray(json?.data?.config?.symbols)
          ? (json.data.config.symbols as string[])
          : [];
        setMonitoredSet(new Set(list.map((s) => String(s).toUpperCase())));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Batch fetch live quotes for visible category
  const fetchQuotes = useCallback(async (tickersCsv: string) => {
    if (!tickersCsv) return;
    try {
      const res = await fetch(
        `https://n1-longbridge.johnnywwy.com/api/watchlist/quotes?symbols=${encodeURIComponent(tickersCsv)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const json = await res.json();
      if (!json?.success || !Array.isArray(json.data)) return;
      const next: Record<string, SidebarQuote> = {};
      for (const row of json.data as SidebarQuote[]) {
        if (row?.symbol) next[row.symbol.toUpperCase()] = row;
      }
      setQuotes((prev) => ({ ...prev, ...next }));
    } catch {
      // ignore transient quote error
    }
  }, []);

  useEffect(() => {
    if (collapsed && !mobileDrawer) return;
    if (!visibleTickersKey) return;
    void fetchQuotes(visibleTickersKey);
    const timer = window.setInterval(() => {
      void fetchQuotes(visibleTickersKey);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [collapsed, mobileDrawer, visibleTickersKey, fetchQuotes]);

  const toggleSort = (field: SidebarSortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDir("desc");
    } else if (sortDir === "desc") {
      setSortDir("asc");
    } else {
      setSortField("default");
    }
  };

  const normalizedKeyword = keyword.trim().toLowerCase();
  const searchedSymbols = useMemo(() => {
    const filtered = normalizedKeyword
      ? visibleSymbols.filter((item) =>
          [
            item.ticker,
            item.name,
            item.nameCn,
            item.nameHk,
            item.nameEn,
            item.market,
            item.exchange,
          ]
            .filter(Boolean)
            .some((value) =>
              String(value).toLowerCase().includes(normalizedKeyword),
            ),
        )
      : visibleSymbols;

    if (sortField === "default") return filtered;
    const dir = sortDir === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      const qa = quotes[a.ticker];
      const qb = quotes[b.ticker];
      const va =
        sortField === "price"
          ? qa?.price ?? -Infinity
          : qa && qa.previousClose > 0
            ? (qa.price - qa.previousClose) / qa.previousClose
            : -Infinity;
      const vb =
        sortField === "price"
          ? qb?.price ?? -Infinity
          : qb && qb.previousClose > 0
            ? (qb.price - qb.previousClose) / qb.previousClose
            : -Infinity;
      return (va - vb) * dir;
    });
  }, [visibleSymbols, normalizedKeyword, sortField, sortDir, quotes]);

  if (collapsed && !mobileDrawer) {
    return (
      <aside
        className={`flex h-full w-10 shrink-0 flex-col items-center rounded-lg border py-2.5 transition-all ${
          isDark
            ? "border-[#222a3a] bg-[#12161f]"
            : "border-slate-200 bg-white"
        }`}
      >
        <Tooltip placement="right" title="展开自选股">
          <Button
            size="small"
            type="text"
            className={isDark ? "!text-[#8b98b0] hover:!text-white" : "!text-slate-600"}
            icon={<MenuUnfoldOutlined />}
            onClick={() => onCollapsedChange(false)}
          />
        </Tooltip>
        <div
          className={`mt-3 [writing-mode:vertical-rl] text-xs font-medium tracking-widest ${
            isDark ? "text-[#7c889e]" : "text-slate-500"
          }`}
        >
          自选
        </div>
      </aside>
    );
  }

  return (
    <aside
      className={
        mobileDrawer
          ? `flex h-full min-h-0 w-full flex-col ${isDark ? "bg-[#12161f]" : "bg-white"}`
          : `flex h-full min-h-0 w-[268px] shrink-0 flex-col overflow-hidden rounded-lg border transition-all lg:w-[296px] ${
              isDark
                ? "border-[#222a3a] bg-[#12161f]"
                : "border-slate-200 bg-white"
            }`
      }
    >
      {/* Futu-style Header: Market title dropdown + right action icons */}
      <div
        className={`flex h-11 shrink-0 items-center justify-between border-b px-3 ${
          isDark ? "border-[#1c2333]" : "border-slate-100"
        }`}
      >
        <Dropdown
          trigger={["click"]}
          menu={{
            selectedKeys: [selectedCategory],
            items: visibleCategoryOptions.map((o) => ({
              key: o.value,
              label: `${o.label}${o.count > 0 ? ` (${o.count})` : ""}`,
            })),
            onClick: ({ key }) => setActiveCategory(key),
          }}
        >
          <button
            type="button"
            className={`flex items-center gap-1 text-[15px] font-semibold transition ${
              isDark ? "text-[#e5eaf3] hover:text-white" : "text-slate-900 hover:text-slate-700"
            }`}
          >
            <span>{selectedCategoryObj?.label || "自选"}</span>
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" className="opacity-65">
              <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </Dropdown>

        <Space size={2}>
          <Tooltip title="筛选当前列表">
            <Button
              size="small"
              type="text"
              className={
                showFilter || keyword
                  ? "!text-[#2f6bff]"
                  : isDark
                    ? "!text-[#8b98b0] hover:!text-white"
                    : "!text-slate-600"
              }
              icon={
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
                </svg>
              }
              onClick={() => setShowFilter((v) => !v)}
            />
          </Tooltip>
          <Tooltip title="搜索添加自选股">
            <Button
              size="small"
              type="text"
              className={isDark ? "!text-[#8b98b0] hover:!text-white" : "!text-slate-600"}
              icon={<PlusOutlined />}
              onClick={onOpenSearch}
            />
          </Tooltip>
          {!mobileDrawer && (
            <Tooltip title="折叠自选股">
              <Button
                size="small"
                type="text"
                className={isDark ? "!text-[#8b98b0] hover:!text-white" : "!text-slate-600"}
                icon={<MenuFoldOutlined />}
                onClick={() => onCollapsedChange(true)}
              />
            </Tooltip>
          )}
        </Space>
      </div>

      {/* Futu-style Group Pill Strip */}
      <div
        className={`flex shrink-0 items-center gap-1.5 overflow-x-auto px-2.5 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          isDark ? "border-b border-[#1c2333]" : "border-b border-slate-100"
        }`}
      >
        {visibleCategoryOptions.map((option) => {
          const active = option.value === selectedCategory;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => setActiveCategory(option.value)}
              className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                active
                  ? isDark
                    ? "border-[#3b4760] bg-[#202838] text-[#e5eaf3]"
                    : "border-[#2f6bff]/40 bg-blue-50 text-[#2f6bff]"
                  : isDark
                    ? "border-[#222a3a] bg-transparent text-[#7c889e] hover:border-[#334155] hover:text-[#cbd5e1]"
                    : "border-slate-200 bg-transparent text-slate-600 hover:bg-slate-50"
              }`}
            >
              {option.label}
              {option.count > 0 ? ` ${option.count}` : ""}
            </button>
          );
        })}
      </div>

      {/* Collapsible Filter input */}
      {(showFilter || keyword) && (
        <div
          className={`flex shrink-0 items-center gap-1.5 border-b px-2.5 py-1.5 ${
            isDark ? "border-[#1c2333]" : "border-slate-100"
          }`}
        >
          <Input.Search
            allowClear
            size="small"
            placeholder="筛选代码 / 名称"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
      )}

      {/* Futu 3-Column Header: 名称代码 | 最新价 | 涨跌幅 */}
      <div
        className={`grid shrink-0 grid-cols-[minmax(0,1fr)_66px_58px] items-center gap-1 border-b px-3 py-1.5 text-[11px] ${
          isDark
            ? "border-[#1c2333] text-[#7c889e]"
            : "border-slate-100 text-slate-400"
        }`}
      >
        <span>名称代码</span>
        <button
          type="button"
          onClick={() => toggleSort("price")}
          className={`text-right transition ${
            isDark ? "hover:text-[#e5eaf3]" : "hover:text-slate-700"
          }`}
        >
          最新价{sortField === "price" ? (sortDir === "desc" ? "↓" : "↑") : ""}
        </button>
        <button
          type="button"
          onClick={() => toggleSort("changePct")}
          className={`text-right transition ${
            isDark ? "hover:text-[#e5eaf3]" : "hover:text-slate-700"
          }`}
        >
          涨跌幅{sortField === "changePct" ? (sortDir === "desc" ? "↓" : "↑") : ""}
        </button>
      </div>

      {/* Futu Stock Rows */}
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto px-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {loading && (
          <div className="px-2 py-2 text-xs text-[#64748b]">加载中...</div>
        )}
        {error && !loading && (
          <div className="px-2 py-2 text-xs text-amber-500">{error}</div>
        )}
        {searchedSymbols.map((item) => {
          const active = item.ticker === activeTicker;
          const shortCode = item.ticker.replace(/\.(US|SH|SZ|HK)$/i, "");
          const q = quotes[item.ticker];
          const hasQuote = Boolean(q && Number.isFinite(q.price) && q.price > 0);
          const changePct =
            hasQuote && q.previousClose > 0
              ? ((q.price - q.previousClose) / q.previousClose) * 100
              : null;
          const isUp = (changePct ?? 0) >= 0;
          const priceColorClass = !hasQuote
            ? isDark
              ? "text-[#64748b]"
              : "text-slate-400"
            : isUp
              ? "text-[#f23645]"
              : isDark
                ? "text-[#00b87c]"
                : "text-[#089981]";
          const hasBell = monitoredSet.has(item.ticker.toUpperCase());

          return (
            <button
              key={item.ticker}
              type="button"
              onClick={() => onSelect(item)}
              className={`grid grid-cols-[minmax(0,1fr)_66px_58px] items-center gap-1 rounded-md border px-2 py-2 text-left transition-colors ${
                isDark
                  ? active
                    ? "border-[#94a3b8]/70 bg-[#1a2232]"
                    : "border-transparent hover:bg-[#171e2c]"
                  : active
                    ? "border-[#2f6bff]/70 bg-blue-50/70"
                    : "border-transparent hover:bg-slate-50"
              }`}
            >
              <div className="min-w-0">
                <div
                  className={`truncate text-[13px] font-medium leading-[18px] ${
                    isDark ? "text-[#e5eaf3]" : "text-slate-900"
                  }`}
                >
                  {item.name}
                </div>
                <div
                  className={`mt-0.5 flex items-center gap-1 text-[11px] leading-[14px] ${
                    isDark ? "text-[#7c889e]" : "text-slate-500"
                  }`}
                >
                  <span className="truncate">{shortCode}</span>
                  {hasBell && (
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="#ff7a1a"
                      className="shrink-0"
                      aria-label="已开启日内提醒"
                    >
                      <path d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm6.36-5.29L17 15.35V10a5 5 0 0 0-4-4.9V4a1 1 0 1 0-2 0v1.1A5 5 0 0 0 7 10v5.35l-1.36 1.36A1 1 0 0 0 6.34 18.4h11.32a1 1 0 0 0 .7-1.69z" />
                    </svg>
                  )}
                </div>
              </div>

              <div
                className={`text-right font-mono text-[13px] font-medium tabular-nums ${priceColorClass}`}
              >
                {hasQuote ? formatSidebarPrice(q.price) : "—"}
              </div>

              <div
                className={`text-right font-mono text-[13px] font-medium tabular-nums ${priceColorClass}`}
              >
                {changePct !== null
                  ? `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`
                  : "—"}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

function SecuritySearchModal({
  open,
  keyword,
  results,
  loading,
  addingSymbol,
  onKeywordChange,
  onSearch,
  onAdd,
  onClose,
}: {
  open: boolean;
  keyword: string;
  results: SecuritySearchResult[];
  loading: boolean;
  addingSymbol: string | null;
  onKeywordChange: (value: string) => void;
  onSearch: (keyword?: string) => void;
  onAdd: (item: SecuritySearchResult) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="添加自选股"
      open={open}
      footer={null}
      width={560}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="flex flex-col gap-3">
        <Input.Search
          autoFocus
          allowClear
          placeholder="输入股票代码或名称，例如 Tesla、腾讯、AAPL"
          value={keyword}
          loading={loading}
          enterButton="搜索"
          onChange={(event) => onKeywordChange(event.target.value)}
          onSearch={(value) => onSearch(value)}
        />
        <div className="max-h-[420px] overflow-auto rounded-md border border-slate-200">
          <Spin spinning={Boolean(addingSymbol)} tip="正在添加自选股">
            {results.length === 0 && !loading ? (
              <div className="py-10">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="输入关键词搜索" />
              </div>
            ) : (
              results.map((item) => (
                <div
                  key={item.symbol}
                  className="flex items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {item.symbol}
                      </span>
                      <Tag bordered={false}>{item.market || "--"}</Tag>
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-500">
                      {item.nameCn || item.name || item.nameEn || item.nameHk || item.symbol}
                    </div>
                  </div>
                  <Tooltip title="添加到自选股">
                    <Button
                      size="small"
                      type="primary"
                      icon={<PlusOutlined />}
                      loading={addingSymbol === item.symbol}
                      disabled={Boolean(addingSymbol)}
                      onClick={() => onAdd(item)}
                    />
                  </Tooltip>
                </div>
              ))
            )}
          </Spin>
        </div>
      </div>
    </Modal>
  );
}

function LeftToolbar({
  visible,
  activeTool,
  isDark = true,
  onToolSelect,
  onClear,
}: {
  visible: boolean;
  activeTool: string | null;
  isDark?: boolean;
  onToolSelect: (tool: DrawingTool) => void;
  onClear: () => void;
}) {
  if (!visible) return null;
  return (
    <aside
      className={`min-h-0 overflow-hidden border-r ${
        isDark
          ? "border-[#1f2838] bg-[#12161f]"
          : "border-slate-200 bg-white"
      }`}
    >
      <div className="flex h-full w-10 flex-col items-center gap-1 py-2">
        {drawingTools.map((tool) => (
          <Tooltip key={tool.overlay} placement="right" title={tool.label}>
            <Button
              size="small"
              className={
                activeTool === tool.overlay
                  ? "!bg-[#2f6bff]/20 !text-[#2f6bff]"
                  : isDark
                    ? "!text-[#7c889e] hover:!text-white"
                    : "!text-slate-600 hover:!text-slate-900"
              }
              type="text"
              icon={tool.icon}
              onClick={() => onToolSelect(tool)}
            />
          </Tooltip>
        ))}
        <Divider className={`my-1.5 ${isDark ? "!border-[#1f2838]" : ""}`} />
        <Tooltip placement="right" title="显示/隐藏">
          <Button size="small" type="text" className={isDark ? "!text-[#7c889e]" : "!text-slate-600"} icon={<EyeOutlined />} />
        </Tooltip>
        <Tooltip placement="right" title="锁定">
          <Button size="small" type="text" className={isDark ? "!text-[#7c889e]" : "!text-slate-600"} icon={<LockOutlined />} />
        </Tooltip>
        <div className="flex-1" />
        <Tooltip placement="right" title="清除画线">
          <Button
            danger
            size="small"
            type="text"
            icon={<DeleteOutlined />}
            onClick={onClear}
          />
        </Tooltip>
        <Tooltip placement="right" title="重置">
          <Button size="small" type="text" className={isDark ? "!text-[#7c889e]" : "!text-slate-600"} icon={<ClearOutlined />} onClick={onClear} />
        </Tooltip>
      </div>
    </aside>
  );
}

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-[140px] items-center justify-between gap-6">
      <span className="text-sm text-[#cbd5e1]">{label}</span>
      {children}
    </div>
  );
}

function readCachedWatchSymbols(): WatchSymbol[] {
  try {
    const raw = window.localStorage.getItem(WATCH_SYMBOLS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WatchSymbol[]) : [];
  } catch {
    return [];
  }
}

function saveCachedWatchSymbols(stocks: WatchSymbol[]) {
  try {
    window.localStorage.setItem(WATCH_SYMBOLS_CACHE_KEY, JSON.stringify(stocks.slice(0, 600)));
  } catch {
    // ignore storage quota errors
  }
}

async function fetchWatchSymbols() {
  const response = await fetch(STOCKS_API_URL, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Stock api failed: ${response.status}`);
  }

  const payload = await response.json();
  const rawStocks = extractStockRows(payload);

  return rawStocks
    .map(normalizeWatchSymbol)
    .filter((item: WatchSymbol | null): item is WatchSymbol => item !== null)
    .filter((item) => visibleStockCategoryValues.has(item.category ?? ""))
    .filter(createWatchSymbolDedupe());
}

function normalizeWatchSymbol(raw: Record<string, unknown>): WatchSymbol | null {
  const ticker = String(raw.ticker ?? raw.symbol ?? raw.code ?? "").trim();
  if (!ticker) return null;

  const suffixMarket = ticker.includes(".") ? ticker.split(".").at(-1) : "";
  const nameCn = getStringValue(raw.nameCn);
  const nameHk = getStringValue(raw.nameHk);
  const nameEn = getStringValue(raw.nameEn);
  const watchedPrice = getStringValue(raw.watchedPrice);
  const market =
    getStringValue(raw.market) ||
    getStringValue(raw.region) ||
    getStringValue(raw.exchange) ||
    suffixMarket ||
    "";
  const category =
    getStringValue(raw.category ?? raw.__category) ||
    inferStockCategory(ticker, market, getStringValue(raw.board));
  return {
    ticker,
    name:
      nameCn ||
      getStringValue(raw.name) ||
      getStringValue(raw.displayName) ||
      getStringValue(raw.companyName) ||
      nameEn ||
      ticker,
    market,
    category,
    nameCn,
    nameHk,
    nameEn,
    exchange: getStringValue(raw.exchange),
    currency: getStringValue(raw.currency),
    board: getStringValue(raw.board),
    watchedAt: getStringValue(raw.watchedAt),
    watchedPrice,
    groupId: normalizeGroupId(raw.groupId ?? raw.group_id),
    groupName: getStringValue(raw.groupName ?? raw.group_name),
    isSignalGroup:
      category === "ntpSignals" ||
      category === "lmacdSignals" ||
      category === "confluenceSignals" ||
      category === "weeklyNtpSignals" ||
      category === "weeklyLmacdSignals" ||
      category === "weeklyConfluenceSignals",
    pricePrecision: Number(raw.pricePrecision ?? 2),
    volumePrecision: Number(raw.volumePrecision ?? 2),
  };
}

function normalizeGroupId(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizeTickerInput(value: string) {
  return value.trim().toUpperCase();
}

async function updateWatchlistSymbol({
  symbol,
  mode,
  groupId,
}: {
  symbol: string;
  mode: "add" | "remove";
  groupId?: number | null;
}) {
  const response = await fetch(WATCHLIST_SYMBOLS_API_URL, {
    method: mode === "add" ? "POST" : "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ symbol, groupId }),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(
      getStringValue(payload?.message) ||
        `Watchlist ${mode} api failed: ${response.status}`,
    );
  }

  return response.json();
}

async function searchSecurities(keyword: string) {
  const url = new URL(SECURITY_SEARCH_API_URL);
  url.searchParams.set("q", keyword);
  url.searchParams.set("limit", "30");

  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(
      getStringValue(payload?.message) ||
        `Security search api failed: ${response.status}`,
    );
  }

  const payload = await response.json();
  const data = Array.isArray(payload?.data) ? payload.data : [];

  return data
    .map(normalizeSecuritySearchResult)
    .filter(
      (item: SecuritySearchResult | null): item is SecuritySearchResult =>
        item !== null,
    );
}

function normalizeSecuritySearchResult(
  raw: Record<string, unknown>,
): SecuritySearchResult | null {
  const symbol = getStringValue(raw.symbol ?? raw.ticker);
  if (!symbol) return null;

  return {
    symbol,
    ticker: getStringValue(raw.ticker) || symbol,
    code: getStringValue(raw.code),
    market: getStringValue(raw.market),
    name: getStringValue(raw.name),
    nameCn: getStringValue(raw.nameCn),
    nameHk: getStringValue(raw.nameHk),
    nameEn: getStringValue(raw.nameEn),
    exchange: getStringValue(raw.exchange),
    currency: getStringValue(raw.currency),
    board: getStringValue(raw.board),
  };
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function inferStockCategory(ticker: string, market: string, board: string) {
  if (board.toLowerCase().includes("option")) return "usOptions";
  if (ticker.endsWith(".HK") || market === "HK") return "hk";
  if (ticker.endsWith(".SH") || ticker.endsWith(".SZ") || market === "CN") {
    return "cn";
  }
  if (ticker.endsWith(".US") || market === "US") return "us";
  return "other";
}

function extractStockRows(payload: unknown): Record<string, unknown>[] {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  const source = data ?? root;
  if (!source) return asRecordArray(payload);

  const categoryRows = extractCategoryRows(source);
  if (categoryRows.length > 0) {
    return categoryRows;
  }

  const directRows = [
    ...asRecordArray(source.stocks),
    ...asRecordArray(source.securities),
  ];
  if (directRows.length > 0) return directRows;

  const stockMap = collectStockDetails(source);
  const orderedSymbols = asStringArray(source.symbols);
  if (orderedSymbols.length > 0) {
    return orderedSymbols.map((symbol) => stockMap.get(symbol) ?? { symbol });
  }

  return Array.from(stockMap.values());
}

function extractCategoryRows(source: Record<string, unknown>) {
  const categories = asRecord(source.categories);
  if (!categories) return [];

  return stockCategoryOptions.flatMap((option) =>
    visibleStockCategoryValues.has(option.value)
      ? asRecordArray(categories[option.value]).map((row) => ({
          ...row,
          __category: option.value,
        }))
      : [],
  );
}

function collectStockDetails(source: Record<string, unknown>) {
  const stockMap = new Map<string, Record<string, unknown>>();
  const saveRows = (rows: Record<string, unknown>[], category?: string) => {
    rows.forEach((row) => {
      const symbol = getStringValue(row.symbol ?? row.ticker ?? row.code);
      if (symbol && !stockMap.has(symbol)) {
        stockMap.set(symbol, category ? { ...row, __category: category } : row);
      }
    });
  };

  const categories = asRecord(source.categories);
  if (categories) {
    Object.entries(categories).forEach(([category, rows]) =>
      saveRows(asRecordArray(rows), category),
    );
  }

  asRecordArray(source.groups).forEach((group) => {
    saveRows(asRecordArray(group.securities));
  });

  saveRows(asRecordArray(source.stocks));
  saveRows(asRecordArray(source.securities));

  return stockMap;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item),
      )
    : [];
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .map((item) => getStringValue(item))
        .filter((item): item is string => Boolean(item))
    : [];
}

function getStringValue(value: unknown) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function createWatchSymbolDedupe() {
  const seen = new Set<string>();
  return (item: WatchSymbol) => {
    const key = `${item.category || "other"}:${item.ticker}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
}

function renderNtpSignalOverlays(
  chart: Chart,
  bars: KLineData[],
  visible: boolean,
) {
  chart.removeOverlay({ groupId: NTP_SIGNAL_GROUP_ID });
  if (!visible || bars.length < 16) return;

  const stackSlots = new Map<string, number>();
  const signals = bars.flatMap(
    (bar) => (bar as BackendKLineData).backendIndicators?.ntpSignals ?? [],
  );
  const overlays = signals.map<OverlayCreate>((signal) => {
    const stackKey = `${signal.timestamp}:${signal.side}`;
    const slot = stackSlots.get(stackKey) ?? 0;
    stackSlots.set(stackKey, slot + 1);

    return {
      name: "ntpSignal",
      groupId: NTP_SIGNAL_GROUP_ID,
      lock: true,
      zLevel: 24,
      points: [{ timestamp: signal.timestamp, value: signal.value }],
      extendData: {
        text: signal.text,
        side: signal.side,
        slot,
      },
    };
  });

  if (overlays.length > 0) chart.createOverlay(overlays);
}

function renderLmacdSignalOverlays(
  chart: Chart,
  bars: KLineData[],
  visible: boolean,
) {
  chart.removeOverlay({ groupId: LMACD_SIGNAL_GROUP_ID });
  if (!visible || bars.length < 40) return;

  const stackSlots = new Map<string, number>();
  const signals = bars.flatMap(
    (bar) => (bar as BackendKLineData).backendIndicators?.lmacdSignals ?? [],
  );
  const overlays = signals.map<OverlayCreate>(
    (signal) => {
      const stackSide =
        signal.kind === "bottomBuy" ||
        signal.kind === "bullishDivergence" ||
        signal.kind === "bottomDisappear"
          ? "bottom"
          : "top";
      const stackKey = `${signal.timestamp}:${stackSide}`;
      const slot = stackSlots.get(stackKey) ?? 0;
      stackSlots.set(stackKey, slot + 1);

      return {
        name: "lmacdSignal",
        groupId: LMACD_SIGNAL_GROUP_ID,
        paneId: INDICATOR_PANE_ID,
        lock: true,
        zLevel: 28,
        points: [{ timestamp: signal.timestamp, value: signal.value }],
        extendData: {
          text: signal.text,
          kind: signal.kind,
          slot,
        },
      };
    },
  );

  if (overlays.length > 0) chart.createOverlay(overlays);
}

function renderOrbOverlays(chart: Chart, bars: KLineData[], visible: boolean) {
  chart.removeOverlay({ groupId: ORB_OVERLAY_GROUP_ID });
  if (!visible || bars.length < 2) return;

  const { ranges, signals } = calculateOrbData(bars);
  const overlays: OverlayCreate[] = [];

  ranges.forEach((range) => {
    overlays.push(
      {
        name: "segment",
        groupId: ORB_OVERLAY_GROUP_ID,
        lock: true,
        zLevel: 12,
        needDefaultPointFigure: false,
        points: [
          { timestamp: range.startTimestamp, value: range.high },
          { timestamp: range.endTimestamp, value: range.high },
        ],
        styles: {
          line: {
            color: "rgba(242, 54, 69, 0.72)",
            size: 1,
            style: "dashed",
            dashedValue: [5, 4],
          },
        },
      },
      {
        name: "segment",
        groupId: ORB_OVERLAY_GROUP_ID,
        lock: true,
        zLevel: 12,
        needDefaultPointFigure: false,
        points: [
          { timestamp: range.startTimestamp, value: range.low },
          { timestamp: range.endTimestamp, value: range.low },
        ],
        styles: {
          line: {
            color: "rgba(8, 153, 129, 0.72)",
            size: 1,
            style: "dashed",
            dashedValue: [5, 4],
          },
        },
      },
    );
  });

  const stackSlots = new Map<string, number>();
  signals.forEach((signal) => {
    const stackKey = `${signal.timestamp}:${signal.side}`;
    const slot = stackSlots.get(stackKey) ?? 0;
    stackSlots.set(stackKey, slot + 1);
    overlays.push({
      name: "ntpSignal",
      groupId: ORB_OVERLAY_GROUP_ID,
      lock: true,
      zLevel: 26,
      points: [{ timestamp: signal.timestamp, value: signal.value }],
      extendData: {
        text: signal.text,
        side: signal.side,
        slot,
      },
    });
  });

  if (overlays.length > 0) chart.createOverlay(overlays);
}

function calculateOrbData(bars: KLineData[]) {
  const ranges: Array<{
    startTimestamp: number;
    endTimestamp: number;
    high: number;
    low: number;
  }> = [];
  const signals: Array<{
    timestamp: number;
    value: number;
    text: string;
    side: "buy" | "sell";
  }> = [];
  const sessions = groupBarsBySession(bars);

  sessions.forEach((sessionBars) => {
    if (sessionBars.length < 2) return;
    const firstTimestamp = Number(sessionBars[0].timestamp);
    const rangeEndTime = firstTimestamp + ORB_RANGE_MINUTES * 60 * 1000;
    const rangeBars = sessionBars.filter(
      (bar) => Number(bar.timestamp) < rangeEndTime,
    );
    if (rangeBars.length === 0 || rangeBars.length === sessionBars.length) return;

    const high = Math.max(...rangeBars.map((bar) => Number(bar.high)));
    const low = Math.min(...rangeBars.map((bar) => Number(bar.low)));
    const lastSessionTimestamp = Number(sessionBars.at(-1)?.timestamp ?? firstTimestamp);
    ranges.push({
      startTimestamp: firstTimestamp,
      endTimestamp: lastSessionTimestamp,
      high,
      low,
    });

    let previousClose = Number(rangeBars.at(-1)?.close);
    for (let index = rangeBars.length; index < sessionBars.length; index += 1) {
      const bar = sessionBars[index];
      const close = Number(bar.close);
      if (previousClose <= high && close > high) {
        signals.push({
          timestamp: Number(bar.timestamp),
          value: Number(bar.high),
          text: "ORB买",
          side: "buy",
        });
      }
      if (previousClose >= low && close < low) {
        signals.push({
          timestamp: Number(bar.timestamp),
          value: Number(bar.low),
          text: "ORB卖",
          side: "sell",
        });
      }
      previousClose = close;
    }
  });

  return { ranges, signals };
}

function groupBarsBySession<T extends { timestamp?: number }>(bars: T[]) {
  const sessions = new Map<string, T[]>();
  bars.forEach((bar) => {
    const timestamp = Number(bar.timestamp);
    if (!Number.isFinite(timestamp)) return;
    const key = new Date(timestamp).toISOString().slice(0, 10);
    const list = sessions.get(key) ?? [];
    list.push(bar);
    sessions.set(key, list);
  });

  return Array.from(sessions.values()).map((sessionBars) =>
    sessionBars.sort((a, b) => Number(a.timestamp) - Number(b.timestamp)),
  );
}

function renderTrendTurningPoints(
  chart: Chart,
  bars: KLineData[],
  visible: boolean,
  threshold: number,
) {
  chart.removeOverlay({ groupId: TREND_TURNING_GROUP_ID });
  if (!visible) {
    return [];
  }

  const points = calculateMajorTurningPoints(bars, threshold);
  if (points.length < 2) return points;

  const overlays: OverlayCreate[] = [];
  points.forEach((point) => {
    overlays.push({
      name: "trendTurnMarker",
      groupId: TREND_TURNING_GROUP_ID,
      lock: true,
      zLevel: 20,
      points: [{ timestamp: point.timestamp, value: point.value }],
      extendData: {
        kind: point.kind,
        label: `${point.kind === "high" ? "高点" : "低点"} ${Math.round(point.value)}`,
      },
    });
  });

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    overlays.push({
      name: "segment",
      groupId: TREND_TURNING_GROUP_ID,
      lock: true,
      zLevel: 10,
      needDefaultPointFigure: false,
      points: [
        { timestamp: previous.timestamp, value: previous.value },
        { timestamp: current.timestamp, value: current.value },
      ],
      styles: {
        line: {
          color: getTurningPointTheme(current.kind).lineColor,
          size: 1,
          style: "dashed",
          dashedValue: [5, 4],
        },
      },
    });
  }

  chart.createOverlay(overlays);
  return points;
}

function formatPrice(value: number) {
  if (Math.abs(value) >= 1000) return value.toFixed(0);
  if (Math.abs(value) >= 10) return value.toFixed(2);
  return value.toFixed(4);
}

function mergeMarketBars(
  current: KLineData[],
  next: KLineData[],
  loadType: DataLoadType,
) {
  if (next.length === 0) return current;
  const merged =
    loadType === "forward"
      ? [...next, ...current]
      : loadType === "backward" || loadType === "update"
        ? [...current, ...next]
        : next;
  const byTimestamp = new Map<number, KLineData>();
  merged.forEach((bar) => byTimestamp.set(Number(bar.timestamp), bar));
  return Array.from(byTimestamp.values()).sort(
    (a, b) => Number(a.timestamp) - Number(b.timestamp),
  );
}

function findTurningPointByPixel(
  chart: Chart,
  points: TurningPoint[],
  x: number,
  y: number,
): TurningPointHover | null {
  for (const point of points) {
    const pixel = chart.convertToPixel(
      { timestamp: point.timestamp, value: point.value },
      { paneId: "candle_pane", absolute: true },
    ) as Partial<{ x: number; y: number }>;
    if (typeof pixel.x !== "number" || typeof pixel.y !== "number") continue;

    const labelY = pixel.y + (point.kind === "high" ? -23 : 23);
    const labelWidth = Math.max(48, `${point.kind === "high" ? "高点" : "低点"} ${Math.round(point.value)}`.length * 11 + 16);
    const isInside =
      x >= pixel.x - labelWidth / 2 &&
      x <= pixel.x + labelWidth / 2 &&
      y >= labelY - 14 &&
      y <= labelY + 14;
    if (isInside) {
      return {
        ...point,
        x: pixel.x,
        y: labelY,
        roundedValue: Math.max(1, Math.round(point.value)),
      };
    }
  }
  return null;
}

function renderDailyTrendSegments(
  chart: Chart | null,
  segments: DailyTrendSegment[],
  visible: boolean,
) {
  if (!chart) return;
  chart.removeOverlay({ groupId: DAILY_TREND_GROUP_ID });
  if (!visible || segments.length === 0) return;

  chart.createOverlay(
    segments.map((segment) => ({
      name: "dailyTrendSegment",
      groupId: DAILY_TREND_GROUP_ID,
      lock: true,
      zLevel: 1,
      points: [
        { timestamp: segment.startTimestamp, value: segment.startPrice },
        { timestamp: segment.endTimestamp, value: segment.endPrice },
      ],
      extendData: {
        direction: segment.direction,
        intervalDays: Math.max(
          1,
          Math.round(
            Math.abs(segment.endTimestamp - segment.startTimestamp) / DAY_MS,
          ),
        ),
      },
    })),
  );
}

function calculateGannProjectionFromPrice(
  price: number,
  trend: Trend,
  source?: string,
): Omit<GannProjectionPayload, "updatedAt"> {
  const clickedValue = Math.max(1, Math.round(Number(price) || 1));
  const loop = getProjectionLoopForValue(clickedValue);
  const matrix = generateGannMatrix(1, 1, loop);
  const position = findNumberPosition(matrix, clickedValue);
  const r = position.r === -1 ? loop : position.r;
  const c = position.c === -1 ? loop : position.c;
  const result = getTrendExtensionPoints(matrix, r, c, trend, {
    loop,
  });

  const lines = [
    ...limitProjectionPoints(result.mainExtension, trend).map((point) => ({
      value: point.value,
      kind: "main" as const,
    })),
    ...limitProjectionPoints(result.crossExtension, trend).map((point) => ({
      value: point.value,
      kind: "cross" as const,
    })),
  ].filter((line) => line.value !== clickedValue);

  return {
    clickedValue,
    trend,
    source,
    lines: dedupeProjectionLines(lines),
  };
}

function getProjectionLoopForValue(value: number) {
  const requiredLoop = Math.ceil((Math.sqrt(Math.max(1, value)) - 1) / 2);
  return Math.max(GANN_PROJECTION_LOOP, requiredLoop + GANN_PROJECTION_POINT_LIMIT);
}

function limitProjectionPoints<T>(points: T[], trend: Trend) {
  return trend === "up" ? points.slice(0, GANN_PROJECTION_POINT_LIMIT) : points;
}

function renderGannProjectionLines(
  chart: Chart | null,
  projection: Omit<GannProjectionPayload, "updatedAt"> | GannProjectionPayload,
  visible: { main: boolean; cross: boolean } = { main: true, cross: false },
) {
  if (!chart) return;
  chart.removeOverlay({ groupId: GANN_PROJECTION_GROUP_ID });

  const overlays: OverlayCreate[] = dedupeProjectionLines(projection.lines)
    .filter((line) => visible[line.kind])
    .slice(0, 96)
    .map((line) => ({
      name: "gannProjectionLine",
      groupId: GANN_PROJECTION_GROUP_ID,
      lock: true,
      zLevel: 16,
      points: [{ timestamp: Date.now(), value: line.value }],
      extendData: {
        kind: line.kind,
        label: formatPrice(line.value),
      },
    }));

  if (overlays.length > 0) chart.createOverlay(overlays);
}

function dedupeProjectionLines(
  lines: Array<{ value: number; kind: "main" | "cross" }>,
) {
  const seen = new Set<string>();
  return lines.filter((line) => {
    const value = Number(line.value);
    if (!Number.isFinite(value) || value <= 0) return false;
    const key = `${line.kind}:${value.toFixed(6)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getInitCacheKey(ticker: string, apiPeriod: string, adjustType: AdjustType) {
  return `init|${ticker}|${apiPeriod}|${adjustType}`;
}

function setMarketCacheEntry(
  key: string,
  data: { bars: KLineData[]; more: DataLoadMore },
) {
  if (marketRequestCache.size >= MARKET_REQUEST_CACHE_MAX && !marketRequestCache.has(key)) {
    const oldestKey = marketRequestCache.keys().next().value;
    if (oldestKey) marketRequestCache.delete(oldestKey);
  }
  marketRequestCache.set(key, {
    expiresAt: Date.now() + MARKET_REQUEST_CACHE_MS,
    data,
  });
}

async function fetchMarketBars(
  ticker: string,
  period: Period,
  loadType: DataLoadType,
  anchorTimestamp: number | null,
  adjustType: AdjustType,
): Promise<{ bars: KLineData[]; more: DataLoadMore }> {
  const apiPeriod = periodToApiPeriod(period);
  const { from, to, count } = getMarketRequestRange(
    period,
    loadType,
    anchorTimestamp,
  );
  const url = new URL(
    `${MARKET_API_BASE}/${apiPeriod}/${encodeURIComponent(ticker)}`,
  );
  url.searchParams.set("count", String(count));
  url.searchParams.set("refresh", "1");
  if (loadType !== "init" && from !== undefined) url.searchParams.set("from", String(from));
  if (loadType !== "init" && to !== undefined) url.searchParams.set("to", String(to));
  url.searchParams.set("adjust", String(adjustType));
  if (
    ticker.toUpperCase().endsWith(".US") &&
    (period.type === "minute" || period.type === "hour")
  ) {
    url.searchParams.set("tradeSession", "all");
  }

  const requestKey =
    loadType === "init"
      ? getInitCacheKey(ticker, apiPeriod, adjustType)
      : url.toString();

  const existingRequest = inflightMarketRequests.get(requestKey);
  if (existingRequest) return existingRequest;

  const request = fetch(url, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`Market api failed: ${response.status}`);
      }

      const payload = await response.json();
      const rawBars = payload?.data?.klines;
      if (!payload?.success || !Array.isArray(rawBars)) {
        throw new Error("Market api returned an unexpected payload");
      }

      const indicatorIndex = buildBackendIndicatorIndex(
        payload?.data?.indicators,
      );
      const bars = rawBars
        .map((bar: Record<string, unknown>) =>
          normalizeApiBar(bar, indicatorIndex),
        )
        .filter((bar: KLineData | null): bar is KLineData => bar !== null)
        .filter((bar: KLineData) => {
          if (loadType === "forward" && anchorTimestamp)
            return bar.timestamp < anchorTimestamp;
          if (loadType === "backward" && anchorTimestamp)
            return bar.timestamp > anchorTimestamp;
          return true;
        })
        .sort((a: KLineData, b: KLineData) => a.timestamp - b.timestamp);

      if (bars.length === 0 && loadType === "init") {
        throw new Error("Market api returned no bars");
      }

      const result = {
        bars,
        more: getMarketLoadMore(loadType, bars.length),
      };

      setMarketCacheEntry(requestKey, result);

      return result;
    })
    .finally(() => {
      inflightMarketRequests.delete(requestKey);
    });

  inflightMarketRequests.set(requestKey, request);
  return request;
}

function getMarketRequestRange(
  period: Period,
  loadType: DataLoadType,
  anchorTimestamp: number | null,
) {
  const now = getRequestNow();
  const step = periodToMilliseconds(period);
  const span = getRequestTimeSpan(period, step);

  if (loadType === "init") {
    return { from: undefined, to: undefined, count: INIT_KLINE_REQUEST_COUNT };
  }

  if (loadType === "forward" && anchorTimestamp) {
    const to = anchorTimestamp - 1;
    const from = Math.max(0, to - span);
    return { from, to, count: Math.min(HISTORY_KLINE_REQUEST_COUNT, getRequestCount(period, from, to)) };
  }

  if ((loadType === "backward" || loadType === "update") && anchorTimestamp) {
    const from = anchorTimestamp + 1;
    const to = Math.max(from, Math.min(now, from + span));
    return { from, to, count: getRequestCount(period, from, to) };
  }

  const from = Math.max(0, now - span);
  return { from, to: now, count: INIT_KLINE_REQUEST_COUNT };
}

function getRequestNow() {
  return Math.floor(Date.now() / REQUEST_NOW_BUCKET_MS) * REQUEST_NOW_BUCKET_MS;
}

function getRequestTimeSpan(period: Period, step: number) {
  if (period.type === "minute") return MINUTE_REQUEST_WINDOW_DAYS * DAY_MS;
  if (period.type === "hour") return HOUR_REQUEST_WINDOW_DAYS * DAY_MS;
  if (period.type === "day") return DAILY_REQUEST_WINDOW_DAYS * DAY_MS;
  return step * MIN_KLINE_REQUEST_COUNT;
}

function getRequestCount(period: Period, from: number, to: number) {
  const step = periodToMilliseconds(period);
  const estimatedBars = Math.ceil(Math.max(0, to - from) / step) + 1;
  return Math.min(
    MAX_KLINE_REQUEST_COUNT,
    Math.max(MIN_KLINE_REQUEST_COUNT, estimatedBars),
  );
}

function getMarketLoadMore(
  loadType: DataLoadType,
  barCount: number,
): DataLoadMore {
  const hasMore = barCount > 0;

  if (loadType === "init") {
    return { backward: false, forward: hasMore };
  }

  if (loadType === "forward") {
    return { backward: false, forward: hasMore };
  }

  if (loadType === "backward") {
    return { backward: hasMore, forward: true };
  }

  if (loadType === "update") {
    return { backward: hasMore, forward: true };
  }

  return { backward: false, forward: hasMore };
}

function buildBackendIndicatorIndex(value: unknown): BackendIndicatorIndex {
  const result: BackendIndicatorIndex = {
    ntpSignals: new Map(),
    lmacdValues: new Map(),
    lmacdSignals: new Map(),
  };
  const root = asRecord(value);
  const ntp = asRecord(root?.ntp);
  const lmacd = asRecord(root?.lmacd);

  asRecordArray(ntp?.signals).forEach((item) => {
    const timestamp = normalizeBackendIndicatorTimestamp(item.timestamp);
    const value = Number(item.value);
    const text = getStringValue(item.text);
    const side = item.side === "buy" || item.side === "sell" ? item.side : null;
    if (timestamp === null || !Number.isFinite(value) || !text || !side) return;

    const list = result.ntpSignals.get(timestamp) ?? [];
    list.push({ timestamp, value, text, side });
    result.ntpSignals.set(timestamp, list);
  });

  asRecordArray(lmacd?.values).forEach((item) => {
    const timestamp = normalizeBackendIndicatorTimestamp(item.timestamp);
    const diff = Number(item.diff);
    const dea = Number(item.dea);
    const macd = Number(item.macd);
    if (timestamp === null || ![diff, dea, macd].every(Number.isFinite)) return;

    result.lmacdValues.set(timestamp, { diff, dea, macd });
  });

  asRecordArray(lmacd?.signals).forEach((item) => {
    const timestamp = normalizeBackendIndicatorTimestamp(item.timestamp);
    const value = Number(item.value);
    const text = getStringValue(item.text);
    const kind = getStringValue(item.kind);
    if (
      timestamp === null ||
      !Number.isFinite(value) ||
      !text ||
      !isLmacdSignalKind(kind)
    ) return;

    const list = result.lmacdSignals.get(timestamp) ?? [];
    list.push({ timestamp, value, text, kind });
    result.lmacdSignals.set(timestamp, list);
  });

  return result;
}

function normalizeBackendIndicatorTimestamp(value: unknown) {
  const timestamp = typeof value === "number"
    ? value
    : new Date(String(value ?? "")).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function isLmacdSignalKind(value: string): value is LmacdSignalKind {
  return [
    "bottomBuy",
    "topSell",
    "bullishDivergence",
    "bearishDivergence",
    "bottomDisappear",
    "topDisappear",
  ].includes(value);
}

function normalizeApiBar(
  raw: Record<string, unknown>,
  indicatorIndex: BackendIndicatorIndex,
): BackendKLineData | null {
  const timestamp = new Date(String(raw.timestamp ?? raw.time)).getTime();
  const open = Number(raw.open);
  const high = Number(raw.high);
  const low = Number(raw.low);
  const close = Number(raw.close);
  const volume = Number(raw.volume ?? 0);
  const turnover = Number(raw.turnover ?? 0);

  if (![timestamp, open, high, low, close].every(Number.isFinite)) return null;

  const backendIndicators: BackendBarIndicators = {
    ntpSignals: indicatorIndex.ntpSignals.get(timestamp) ?? [],
    lmacd: indicatorIndex.lmacdValues.get(timestamp),
    lmacdSignals: indicatorIndex.lmacdSignals.get(timestamp) ?? [],
  };

  return {
    timestamp,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
    turnover: Number.isFinite(turnover) ? turnover : undefined,
    backendIndicators,
  };
}

function periodToApiPeriod(period: Period) {
  if (period.type === "minute") return `${period.span}m`;
  if (period.type === "hour") return `${period.span}h`;
  if (period.type === "day") return "day";
  if (period.type === "week") return "week";
  if (period.type === "month") return period.span === 3 ? "quarter" : "month";
  if (period.type === "year") return "year";
  return `${period.span}s`;
}

function periodToMilliseconds(period: Period) {
  const unitMap = {
    second: 1000,
    minute: 60 * 1000,
    hour: 60 * 60 * 1000,
    day: 24 * 60 * 60 * 1000,
    week: 7 * 24 * 60 * 60 * 1000,
    month: 30 * 24 * 60 * 60 * 1000,
    year: 365 * 24 * 60 * 60 * 1000,
  };
  return unitMap[period.type] * period.span;
}

export default KLineChartPage;
