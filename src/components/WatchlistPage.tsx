import { DeleteOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Input, Spin, message } from 'antd'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { setGlobalAppTheme } from '../App'
import { saveKLineActiveSymbol } from '../utils/kLineStore'

const API_BASE = 'https://n1-longbridge.johnnywwy.com/api'
const STOCKS_API_URL = `${API_BASE}/stocks`
const WATCHLIST_SYMBOLS_API_URL = `${API_BASE}/watchlist/symbols`
const WATCHLIST_QUOTES_API_URL = `${API_BASE}/watchlist/quotes`
const WATCHLIST_SPARKLINES_API_URL = `${API_BASE}/watchlist/sparklines`
const SEARCH_API_URL = `${API_BASE}/securities/search`
const WATCH_CACHE_KEY = 'gann_v2_watch_symbols_cache_v1'

type CategoryKey = 'us' | 'hk' | 'cn'
type SortField = 'default' | 'price' | 'changePct'
type SortDir = 'desc' | 'asc'

interface WatchItem {
  ticker: string
  name: string
  market: string
  category: CategoryKey
  groupId: number | null
}

interface QuoteItem {
  symbol: string
  price: number
  previousClose: number
}

interface SearchStock {
  symbol: string
  name?: string
  nameCn?: string
  nameEn?: string
  market?: string
}

const CATEGORY_TABS: Array<{ key: CategoryKey; label: string }> = [
  { key: 'us', label: '美股' },
  { key: 'hk', label: '港股' },
  { key: 'cn', label: 'A股' },
]

function formatShortCode(symbol: string) {
  return String(symbol || '').replace(/\.(US|SH|SZ|HK)$/i, '')
}

function inferCategory(symbol: string, rawCategory?: string): CategoryKey | null {
  if (rawCategory === 'us' || rawCategory === 'hk' || rawCategory === 'cn') return rawCategory
  if (symbol.endsWith('.US')) return 'us'
  if (symbol.endsWith('.HK')) return 'hk'
  if (symbol.endsWith('.SH') || symbol.endsWith('.SZ')) return 'cn'
  return null
}

function parseLongbridgeStocks(payload: unknown): {
  items: WatchItem[]
  groupIds: Partial<Record<CategoryKey, number>>
} {
  const root = (payload as { data?: Record<string, unknown> })?.data ?? {}
  const groups = Array.isArray(root.groups) ? (root.groups as Array<Record<string, unknown>>) : []
  const groupIds: Partial<Record<CategoryKey, number>> = {}
  for (const g of groups) {
    const name = String(g.name || '').toLowerCase()
    const id = Number(g.id)
    if (!Number.isFinite(id)) continue
    if (name === 'us') groupIds.us = id
    else if (name === 'hk') groupIds.hk = id
    else if (name === 'cn') groupIds.cn = id
  }

  const categories = (root.categories as Record<string, unknown>) ?? {}
  const items: WatchItem[] = []
  const seen = new Set<string>()

  const pushRow = (raw: Record<string, unknown>, fallbackCat: CategoryKey) => {
    const ticker = String(raw.ticker ?? raw.symbol ?? raw.code ?? '').trim().toUpperCase()
    if (!ticker || seen.has(ticker)) return
    const cat = inferCategory(ticker, fallbackCat)
    if (!cat) return
    seen.add(ticker)
    const name = String(raw.nameCn || raw.name || raw.nameEn || ticker)
    const market = String(raw.market || (cat === 'us' ? 'US' : cat === 'hk' ? 'HK' : 'CN'))
    const gid = Number(raw.groupId ?? raw.group_id ?? groupIds[cat] ?? NaN)
    items.push({
      ticker,
      name,
      market,
      category: cat,
      groupId: Number.isFinite(gid) ? gid : groupIds[cat] ?? null,
    })
  }

  for (const cat of ['us', 'hk', 'cn'] as const) {
    const list = Array.isArray(categories[cat]) ? (categories[cat] as Array<Record<string, unknown>>) : []
    for (const row of list) pushRow(row, cat)
  }

  return { items, groupIds }
}

function readCachedItems(): WatchItem[] {
  try {
    const raw = window.localStorage.getItem(WATCH_CACHE_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .map((item: Record<string, unknown>) => {
        const ticker = String(item.ticker || '').trim().toUpperCase()
        const category = inferCategory(ticker, String(item.category || ''))
        if (!ticker || !category) return null
        return {
          ticker,
          name: String(item.name || ticker),
          market: String(item.market || category.toUpperCase()),
          category,
          groupId: typeof item.groupId === 'number' ? item.groupId : null,
        }
      })
      .filter((item): item is WatchItem => item !== null)
  } catch {
    return []
  }
}

function formatQuotePrice(price: number) {
  if (!Number.isFinite(price)) return '—'
  return price >= 1000 ? price.toFixed(2) : price.toFixed(3)
}

type SparklinePayload = number[] | { points: number[]; progress?: number }

function MiniSparkline({
  data,
  previousClose,
  isUp,
  idKey,
}: {
  data?: SparklinePayload
  previousClose?: number
  isUp: boolean
  idKey: string
}) {
  const width = 62
  const height = 26
  const strokeColor = isUp ? '#f23645' : '#00b87c'
  const points = Array.isArray(data) ? data : data?.points || []
  const progress =
    !Array.isArray(data) && typeof data?.progress === 'number' && data.progress > 0
      ? Math.min(1, Math.max(0.05, data.progress))
      : 1

  if (!points || points.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 opacity-30">
        <line x1="2" y1={height / 2} x2={width - 2} y2={height / 2} stroke="currentColor" strokeDasharray="2 2" strokeWidth="1" />
      </svg>
    )
  }

  const allValues = Number.isFinite(previousClose) ? [...points, previousClose as number] : points
  const minVal = Math.min(...allValues)
  const maxVal = Math.max(...allValues)
  const range = maxVal - minVal || 1
  const padY = 3
  const plotWidth = Math.max(4, (width - 2) * progress)

  const toY = (v: number) => padY + ((maxVal - v) / range) * (height - padY * 2)
  const coords = points.map((v, idx) => {
    const x = 1 + (idx / (points.length - 1)) * plotWidth
    const y = toY(v)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const endX = (1 + plotWidth).toFixed(1)
  const linePoints = coords.join(' ')
  const areaPoints = `1,${height} ${linePoints} ${endX},${height}`
  const prevY = Number.isFinite(previousClose) ? toY(previousClose as number) : null
  const gradId = `sp-${idKey.replace(/[^a-zA-Z0-9]/g, '')}`

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      {prevY !== null && (
        <line
          x1="1"
          y1={prevY}
          x2={width - 1}
          y2={prevY}
          stroke="#64748b"
          strokeOpacity="0.45"
          strokeDasharray="2 2"
          strokeWidth="0.8"
        />
      )}
      <polygon points={areaPoints} fill={`url(#${gradId})`} />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={linePoints}
      />
    </svg>
  )
}

export default function WatchlistPage() {
  const navigate = useNavigate()
  const [messageApi, contextHolder] = message.useMessage()

  const [items, setItems] = useState<WatchItem[]>(() => readCachedItems())
  const [groupIds, setGroupIds] = useState<Partial<Record<CategoryKey, number>>>({})
  const [quotes, setQuotes] = useState<Record<string, QuoteItem>>({})
  const [sparklines, setSparklines] = useState<Record<string, SparklinePayload>>({})
  const [activeCategory, setActiveCategory] = useState<CategoryKey>('us')
  const [sortField, setSortField] = useState<SortField>('default')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [busyTicker, setBusyTicker] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchStock[]>([])
  const [searching, setSearching] = useState(false)
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'))

  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'))
    window.addEventListener('gann:kline-theme-change', sync)
    return () => window.removeEventListener('gann:kline-theme-change', sync)
  }, [])

  const fetchQuotesFor = useCallback(async (tickers: string[]) => {
    if (!tickers.length) return
    try {
      const res = await fetch(
        `${WATCHLIST_QUOTES_API_URL}?symbols=${encodeURIComponent(tickers.join(','))}`,
        { cache: 'no-store' }
      )
      const json = await res.json()
      if (!res.ok || !json?.success || !Array.isArray(json.data)) return
      const next: Record<string, QuoteItem> = {}
      for (const row of json.data as QuoteItem[]) {
        if (row?.symbol) next[row.symbol.toUpperCase()] = row
      }
      setQuotes(prev => ({ ...prev, ...next }))
    } catch {
      // ignore transient quote errors
    }
  }, [])

  const fetchSparklinesFor = useCallback(async (tickers: string[]) => {
    const batch = tickers.slice(0, 30)
    if (!batch.length) return
    try {
      const res = await fetch(
        `${WATCHLIST_SPARKLINES_API_URL}?symbols=${encodeURIComponent(batch.join(','))}`,
        { cache: 'no-store' }
      )
      const json = await res.json()
      if (!res.ok || !json?.success || !json.data) return
      setSparklines(prev => ({ ...prev, ...(json.data as Record<string, SparklinePayload>) }))
    } catch {
      // ignore transient sparkline errors
    }
  }, [])

  const loadStocks = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await fetch(STOCKS_API_URL, { cache: 'no-store' })
      if (!res.ok) throw new Error(`加载自选失败: ${res.status}`)
      const payload = await res.json()
      const parsed = parseLongbridgeStocks(payload)
      setItems(parsed.items)
      setGroupIds(parsed.groupIds)
      try {
        window.localStorage.setItem(WATCH_CACHE_KEY, JSON.stringify(parsed.items))
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      if (!silent) {
        messageApi.error(err instanceof Error ? err.message : '加载自选失败')
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }, [messageApi])

  const categoryTickers = useMemo(
    () => items.filter(i => i.category === activeCategory).map(i => i.ticker),
    [items, activeCategory]
  )

  useEffect(() => {
    void loadStocks(items.length > 0)
  }, [loadStocks])

  useEffect(() => {
    if (!categoryTickers.length) return
    void fetchQuotesFor(categoryTickers)
    void fetchSparklinesFor(categoryTickers)
    const timer = window.setInterval(() => {
      void fetchQuotesFor(categoryTickers)
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [categoryTickers, fetchQuotesFor, fetchSparklinesFor])

  useEffect(() => {
    const onPullRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ handled: boolean; promises: Promise<unknown>[] }>).detail
      if (!detail) return
      detail.handled = true
      detail.promises.push(
        loadStocks(true),
        fetchQuotesFor(categoryTickers),
        fetchSparklinesFor(categoryTickers)
      )
    }
    window.addEventListener('gann:pull-refresh', onPullRefresh)
    return () => window.removeEventListener('gann:pull-refresh', onPullRefresh)
  }, [loadStocks, fetchQuotesFor, fetchSparklinesFor, categoryTickers])

  useEffect(() => {
    if (!adding || !query.trim()) {
      setResults([])
      setSearching(false)
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setSearching(true)
      void fetch(`${SEARCH_API_URL}?q=${encodeURIComponent(query.trim())}&limit=20`, {
        signal: controller.signal,
      })
        .then(async res => {
          const payload = await res.json()
          if (!res.ok || !payload.success) throw new Error(payload.message || '搜索失败')
          return (payload.data || []) as SearchStock[]
        })
        .then(list => {
          if (!controller.signal.aborted) {
            setResults(list.filter(item => /\.(US|HK|SH|SZ)$/i.test(item.symbol)))
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([])
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false)
        })
    }, 280)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [adding, query])

  const counts = useMemo(
    () => ({
      us: items.filter(i => i.category === 'us').length,
      hk: items.filter(i => i.category === 'hk').length,
      cn: items.filter(i => i.category === 'cn').length,
    }),
    [items]
  )

  const visibleItems = useMemo(() => {
    const base = items.filter(i => i.category === activeCategory)
    if (sortField === 'default') return base
    const dir = sortDir === 'desc' ? -1 : 1
    return [...base].sort((a, b) => {
      const qa = quotes[a.ticker]
      const qb = quotes[b.ticker]
      const va =
        sortField === 'price'
          ? qa?.price ?? -Infinity
          : qa && qa.previousClose > 0
            ? (qa.price - qa.previousClose) / qa.previousClose
            : -Infinity
      const vb =
        sortField === 'price'
          ? qb?.price ?? -Infinity
          : qb && qb.previousClose > 0
            ? (qb.price - qb.previousClose) / qb.previousClose
            : -Infinity
      return (va - vb) * dir
    })
  }, [items, activeCategory, quotes, sortField, sortDir])

  const toggleSort = (field: 'price' | 'changePct') => {
    if (sortField !== field) {
      setSortField(field)
      setSortDir('desc')
    } else if (sortDir === 'desc') {
      setSortDir('asc')
    } else {
      setSortField('default')
    }
  }

  const handleAdd = async (stock: SearchStock) => {
    const symbol = stock.symbol.toUpperCase()
    const targetCat = inferCategory(symbol) ?? activeCategory
    const targetGroupId = groupIds[targetCat] ?? null
    setBusyTicker(symbol)
    try {
      const res = await fetch(WATCHLIST_SYMBOLS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, groupId: targetGroupId }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok || !payload?.success) throw new Error(payload?.message || '添加自选失败')
      messageApi.success(`已添加 ${formatShortCode(symbol)}`)
      setActiveCategory(targetCat)
      await loadStocks(true)
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : '添加自选失败')
    } finally {
      setBusyTicker(null)
    }
  }

  const handleRemove = async (item: WatchItem) => {
    setBusyTicker(item.ticker)
    try {
      const res = await fetch(WATCHLIST_SYMBOLS_API_URL, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: item.ticker, groupId: item.groupId ?? groupIds[item.category] ?? null }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok || !payload?.success) throw new Error(payload?.message || '删除失败')
      setItems(prev => prev.filter(x => x.ticker !== item.ticker))
      messageApi.success(`已删除 ${formatShortCode(item.ticker)}`)
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : '删除失败')
    } finally {
      setBusyTicker(null)
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-3 pt-3 pb-20 sm:px-5">
      {contextHolder}

      {/* Futu Mobile Style Top Bar */}
      <header className="mb-2 flex h-11 items-center justify-between">
        <h1 className="text-xl font-bold tracking-tight text-foreground">自选</h1>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGlobalAppTheme(isDark ? 'light' : 'dark')}
            className={`rounded px-2.5 py-1 text-xs font-medium transition ${
              isDark
                ? 'bg-[#1b2230] text-[#cbd5e1] hover:bg-[#242e42]'
                : 'bg-slate-200/80 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {isDark ? '白色' : '暗黑'}
          </button>
          <Button
            size="small"
            type={adding ? 'primary' : 'text'}
            icon={<SearchOutlined />}
            onClick={() => {
              setAdding(v => !v)
              setQuery('')
              setResults([])
            }}
          />
          <Button size="small" type="text" onClick={() => setEditing(v => !v)}>
            {editing ? '完成' : '管理'}
          </Button>
        </div>
      </header>

      {/* Futu Style Category Tabs */}
      <div className="mb-1 flex items-center gap-6 border-b border-separator">
        {CATEGORY_TABS.map(tab => {
          const active = activeCategory === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveCategory(tab.key)}
              className={`relative pb-2.5 text-sm font-medium transition ${
                active
                  ? isDark
                    ? 'text-[#f8fafc] after:absolute after:inset-x-0 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-[#ff7a1a]'
                    : 'text-slate-900 after:absolute after:inset-x-0 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-[#2f6bff]'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              {tab.label}
              <span className="ml-1 text-xs opacity-70">{counts[tab.key]}</span>
            </button>
          )
        })}
      </div>

      {/* Search & Add Box */}
      {adding && (
        <section className="my-2.5 rounded-xl border border-separator bg-surface p-3">
          <Input
            autoFocus
            allowClear
            prefix={<SearchOutlined className="text-muted" />}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜索代码或名称，如 SPY、英伟达、腾讯、AAPL"
          />
          {query.trim() && (
            <div className="mt-2 max-h-64 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {searching ? (
                <div className="flex items-center justify-center py-4 text-xs text-muted">
                  <Spin size="small" />
                  <span className="ml-2">正在搜索…</span>
                </div>
              ) : results.length ? (
                results.map(stock => {
                  const exists = items.some(i => i.ticker === stock.symbol.toUpperCase())
                  const displayName = stock.nameCn || stock.name || stock.nameEn || stock.symbol
                  return (
                    <div
                      key={stock.symbol}
                      className="flex items-center justify-between gap-2 border-b border-separator/50 py-2 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-foreground">{displayName}</div>
                        <div className="text-xs text-muted">{formatShortCode(stock.symbol)}</div>
                      </div>
                      <Button
                        size="small"
                        type={exists ? 'default' : 'primary'}
                        disabled={exists || busyTicker === stock.symbol.toUpperCase()}
                        loading={busyTicker === stock.symbol.toUpperCase()}
                        icon={!exists ? <PlusOutlined /> : undefined}
                        onClick={() => void handleAdd(stock)}
                      >
                        {exists ? '已添加' : '添加'}
                      </Button>
                    </div>
                  )
                })
              ) : (
                <div className="py-3 text-center text-xs text-muted">未找到匹配标的</div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Futu 4-Column Header */}
      <div className="grid grid-cols-[minmax(0,1fr)_64px_80px_76px] items-center gap-2 border-b border-separator/70 py-2 text-[11px] text-muted">
        <span>名称 / 代码</span>
        <span className="text-center">分时</span>
        <button
          type="button"
          onClick={() => toggleSort('price')}
          className="text-right hover:text-foreground"
        >
          价格{sortField === 'price' ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}
        </button>
        <button
          type="button"
          onClick={() => toggleSort('changePct')}
          className="text-right hover:text-foreground"
        >
          {editing ? '操作' : `涨跌幅${sortField === 'changePct' ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}`}
        </button>
      </div>

      {/* Futu Watchlist Rows */}
      {loading && items.length === 0 ? (
        <div className="flex justify-center py-14">
          <Spin />
        </div>
      ) : visibleItems.length ? (
        <div>
          {visibleItems.map(item => {
            const q = quotes[item.ticker]
            const hasQuote = Boolean(q && Number.isFinite(q.price) && q.price > 0)
            const changePct =
              hasQuote && q.previousClose > 0
                ? ((q.price - q.previousClose) / q.previousClose) * 100
                : null
            const isUp = (changePct ?? 0) >= 0
            const colorClass = !hasQuote
              ? 'text-muted'
              : isUp
                ? 'text-[#f23645]'
                : 'text-[#00b87c]'
            const pillClass = !hasQuote
              ? isDark
                ? 'bg-[#1b2230] text-[#7c889e]'
                : 'bg-slate-100 text-slate-500'
              : isUp
                ? 'bg-[#f23645] text-white'
                : 'bg-[#00b87c] text-white'

            return (
              <div
                key={item.ticker}
                className="grid min-h-[60px] grid-cols-[minmax(0,1fr)_64px_80px_76px] items-center gap-2 border-b border-separator/50 py-2"
              >
                <button
                  type="button"
                  className="min-w-0 text-left"
                  onClick={() => {
                    saveKLineActiveSymbol({ ticker: item.ticker })
                    navigate('/kline')
                  }}
                >
                  <div className="truncate text-[14px] font-medium leading-5 text-foreground">
                    {item.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    {formatShortCode(item.ticker)}
                  </div>
                </button>

                <button
                  type="button"
                  className="flex items-center justify-center"
                  onClick={() => {
                    saveKLineActiveSymbol({ ticker: item.ticker })
                    navigate('/kline')
                  }}
                >
                  <MiniSparkline
                    data={sparklines[item.ticker]}
                    previousClose={q?.previousClose}
                    isUp={isUp}
                    idKey={item.ticker}
                  />
                </button>

                <div className={`text-right font-mono text-[15px] font-semibold tabular-nums ${colorClass}`}>
                  {hasQuote ? formatQuotePrice(q.price) : '—'}
                </div>

                {editing ? (
                  <div className="flex justify-end">
                    <Button
                      danger
                      size="small"
                      type="text"
                      icon={<DeleteOutlined />}
                      loading={busyTicker === item.ticker}
                      onClick={() => void handleRemove(item)}
                    >
                      删除
                    </Button>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <span
                      className={`inline-flex min-w-[70px] items-center justify-center rounded px-1.5 py-1 font-mono text-[13px] font-semibold tabular-nums ${pillClass}`}
                    >
                      {changePct !== null
                        ? `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`
                        : '—'}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="py-14 text-center text-sm text-muted">
          当前分组暂无自选，点击右上角搜索添加
        </div>
      )}
    </main>
  )
}
