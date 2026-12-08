import { DeleteOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Input, Spin, message } from 'antd'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { setGlobalAppTheme } from '../App'
import { saveKLineActiveSymbol } from '../utils/kLineStore'

const API_BASE = 'https://n1-longbridge.johnnywwy.com/api'
const STOCKS_API_URL = `${API_BASE}/stocks`
const WATCHLIST_SYMBOLS_API_URL = `${API_BASE}/watchlist/symbols`
const SEARCH_API_URL = `${API_BASE}/securities/search`
const WATCH_CACHE_KEY = 'gann_v2_watch_symbols_cache_v1'

type CategoryKey = 'us' | 'hk' | 'cn'

interface WatchItem {
  ticker: string
  name: string
  market: string
  category: CategoryKey
  groupId: number | null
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

export default function WatchlistPage() {
  const navigate = useNavigate()
  const [messageApi, contextHolder] = message.useMessage()

  const [items, setItems] = useState<WatchItem[]>(() => readCachedItems())
  const [groupIds, setGroupIds] = useState<Partial<Record<CategoryKey, number>>>({})
  const [activeCategory, setActiveCategory] = useState<CategoryKey>('us')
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

  useEffect(() => {
    void loadStocks(items.length > 0)
  }, [loadStocks])

  useEffect(() => {
    const onPullRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ handled: boolean; promises: Promise<unknown>[] }>).detail
      if (!detail) return
      detail.handled = true
      detail.promises.push(loadStocks(true))
    }
    window.addEventListener('gann:pull-refresh', onPullRefresh)
    return () => window.removeEventListener('gann:pull-refresh', onPullRefresh)
  }, [loadStocks])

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

  const visibleItems = useMemo(
    () => items.filter(i => i.category === activeCategory),
    [items, activeCategory]
  )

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
      <div className="mb-2 flex items-center gap-6 border-b border-separator">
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
        <section className="mb-3 rounded-xl border border-separator bg-surface p-3">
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

      {/* Column Header */}
      <div className="flex items-center justify-between border-b border-separator/70 py-1.5 text-[11px] text-muted">
        <span>名称 / 代码</span>
        <span>{editing ? '操作' : '市场'}</span>
      </div>

      {/* Watchlist Rows */}
      {loading && items.length === 0 ? (
        <div className="flex justify-center py-14">
          <Spin />
        </div>
      ) : visibleItems.length ? (
        <div>
          {visibleItems.map(item => (
            <div
              key={item.ticker}
              className="flex min-h-[58px] items-center justify-between gap-3 border-b border-separator/50 py-2"
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  saveKLineActiveSymbol({ ticker: item.ticker })
                  navigate('/kline')
                }}
              >
                <div className="truncate text-[15px] font-medium text-foreground">{item.name}</div>
                <div className="mt-0.5 text-xs text-muted">{formatShortCode(item.ticker)}</div>
              </button>

              {editing ? (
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
              ) : (
                <span
                  className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-medium ${
                    isDark ? 'bg-[#1b2230] text-[#8b98b0]' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.market}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="py-14 text-center text-sm text-muted">
          当前分组暂无自选，点击右上角搜索添加
        </div>
      )}
    </main>
  )
}
