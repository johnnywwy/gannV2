import { ftCode } from '../futu'
import { Button, Spin, message } from 'antd'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { setGlobalAppTheme } from '../App'
import { saveKLineActiveSymbol } from '../utils/kLineStore'

const API_BASE = 'https://n1-longbridge.johnnywwy.com/api'
const STOCKS_API_URL = `${API_BASE}/stocks`
const WATCHLIST_QUOTES_API_URL = `${API_BASE}/watchlist/quotes`
const WATCHLIST_SPARKLINES_API_URL = `${API_BASE}/watchlist/sparklines`

type CategoryKey = 'us' | 'hk' | 'cn' | 'other'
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

const CATEGORY_TABS: Array<{ key: CategoryKey; label: string }> = [
  { key: 'us', label: '美股' },
  { key: 'hk', label: '港股' },
  { key: 'cn', label: 'A股' }, {key:'other',label:'其他'},
]

function quickRank(name:string) {
  const first=['大盘','重点关注','行业 ETF','科技七巨头','半导体与存储','全部','美股监控池']
  const i=first.indexOf(name)
  return i>=0?i:name==='中概股'?100:10
}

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

  const [groups,setGroups]=useState<Array<{name:string;type?:string;securities:Array<{symbol:string;name:string;market:string}>}>>([])
  const viewOnly=useMemo(()=>new Set(groups.filter(g=>g.name.endsWith('仅查看')).flatMap(g=>g.securities.map(x=>x.symbol))),[groups])
  const [group,choose]=useState('全部')
  const [stale,setStale]=useState(false)
  const items=useMemo<WatchItem[]>(()=>groups.find(g=>g.name===group)?.securities.map(x=>({ticker:x.symbol,name:x.name,market:x.market,groupId:null,category:inferCategory(x.symbol)??'other'}))??[],[groups,group])
  const [quotes, setQuotes] = useState<Record<string, QuoteItem>>({})
  const [sparklines, setSparklines] = useState<Record<string, SparklinePayload>>({})
  const [activeCategory, setActiveCategory] = useState<CategoryKey>('us')
  const [sortField, setSortField] = useState<SortField>('default')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [loading, setLoading] = useState(false)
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
        `${WATCHLIST_QUOTES_API_URL}?symbols=${encodeURIComponent(tickers.map(ftCode).join(','))}`,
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
        `${WATCHLIST_SPARKLINES_API_URL}?symbols=${encodeURIComponent(batch.map(ftCode).join(','))}`,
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
      if (!Array.isArray(payload?.data?.groups)) throw new Error('富途分组数据不可用')
      setGroups(payload.data.groups)
      setStale(Boolean(payload.data.stale))
      choose(current => payload.data.groups.some((g: { name: string }) => g.name === current) ? current : '全部')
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
    void loadStocks()
    const timer = window.setInterval(()=>{if(!document.hidden)void loadStocks(true)},120000)
    return ()=>window.clearInterval(timer)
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

  const counts = useMemo(
    () => ({
      other:items.filter(i=>i.category==="other").length,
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

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-3 pt-3 pb-20 sm:px-5">
      {contextHolder}

      {/* Futu Mobile Style Top Bar */}
      <header className="mb-2 flex h-11 items-center justify-between">
        <h1 className="text-xl font-bold tracking-tight text-foreground">富途自选</h1>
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
          <select aria-label="富途分组" value={group} className="max-w-[43vw] rounded p-1 bg-surface" onChange={e=>{
            const name=e.target.value
            choose(name)
            setSortField("default")
            setActiveCategory(inferCategory(groups.find(g=>g.name===name)?.securities[0]?.symbol??'')??'other')
          }}>{groups.map(g=><option key={g.name} value={g.name}>{g.name} ({g.securities.length})</option>)}</select>
          <Button size="small" type="text" onClick={()=>{void loadStocks()}}>刷新</Button>
        </div>
      </header>

      {stale && <div className="mb-2 text-xs text-amber-500">富途同步超时 · 显示上次保存的自选</div>}
      <nav aria-label="美股主题" className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {groups.filter(g=>g.type==='VIEW'||g.name==='全部').sort((a,b)=>quickRank(a.name)-quickRank(b.name)).map(g=>
          <button type="button" key={g.name} aria-pressed={group===g.name}
            className={'shrink-0 rounded-full px-3 py-1.5 text-xs font-medium '+(group===g.name?'bg-blue-600 text-white':'bg-slate-400/10 text-muted')}
            onClick={()=>{choose(g.name);setActiveCategory('us');setSortField('default')}}>
            {g.name} <span className="opacity-75">{g.securities.length}</span>
          </button>)}
      </nav>
      {/* Futu Style Category Tabs */}
      <div className="mb-1 flex items-center gap-3 border-b border-separator">
        {CATEGORY_TABS.filter(t=>counts[t.key] || t.key===activeCategory).map(tab => {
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
          {`涨跌幅${sortField === 'changePct' ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}`}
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
                    {viewOnly.has(item.ticker) && <span className="ml-1 rounded bg-amber-500/10 px-1 text-[10px] text-amber-600">仅查看</span>}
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

                  <div className="flex justify-end">
                    <span
                      className={`inline-flex min-w-[70px] items-center justify-center rounded px-1.5 py-1 font-mono text-[13px] font-semibold tabular-nums ${pillClass}`}
                    >
                      {changePct !== null
                        ? `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`
                        : '—'}
                    </span>
                  </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="py-14 text-center text-sm text-muted">
          当前分组暂无自选，请在富途牛牛添加后刷新
        </div>
      )}
    </main>
  )
}
