import DeviceGate from './components/DeviceGate'
import { Icon } from '@iconify/react'
import { ConfigProvider, theme } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import BacktestComingSoonPage from './components/BacktestComingSoonPage'
import IntradaySignalPage from './components/IntradaySignalPage'
import KLineChartPage from './components/KLineChartPage'
import SquareNineWebPage from './platforms/web/SquareNineWebPage'
import StatisticsPage from './components/StatisticsPage'
import WatchlistPage from './components/WatchlistPage'

const THEME_STORAGE_KEY = 'gann_v2_kline_theme_v1'

const menuItems = [
  { path: '/watchlist', label: '自选', icon: { width: 24, height: 24, body: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>' } },
  {
    path: '/',
    label: '九方图',
    icon: {
      width: 24,
      height: 24,
      body: '<g fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></g>',
    },
  },
  { path: '/kline', label: 'K线图', icon: 'gravity-ui:chart-column' },
  {
    path: '/intraday',
    label: '日内',
    icon: {
      width: 24,
      height: 24,
      body: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/>',
    },
  },
  { path: '/backtest', label: '回溯测试', icon: 'gravity-ui:flask' },
]

function readStoredTheme(): 'dark' | 'light' {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function setGlobalAppTheme(next: 'dark' | 'light') {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next)
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('gann:kline-theme-change', { detail: next }))
}

function App() {
  const [appTheme, setAppTheme] = useState<'dark' | 'light'>(readStoredTheme)
  const isDark = appTheme === 'dark'

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light')
  }, [isDark])

  useEffect(() => {
    const syncTheme = (event?: Event) => {
      const detail = (event as CustomEvent<'dark' | 'light'> | undefined)?.detail
      if (detail === 'dark' || detail === 'light') {
        setAppTheme(detail)
        return
      }
      setAppTheme(readStoredTheme())
    }
    window.addEventListener('gann:kline-theme-change', syncTheme)
    window.addEventListener('storage', syncTheme)
    return () => {
      window.removeEventListener('gann:kline-theme-change', syncTheme)
      window.removeEventListener('storage', syncTheme)
    }
  }, [])

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: isDark
          ? {
              colorBgContainer: '#12161f',
              colorBgElevated: '#1b2230',
              colorBgLayout: '#0b0e14',
              colorBorder: '#222a3a',
              colorPrimary: '#2f6bff',
              colorText: '#e5eaf3',
              colorTextSecondary: '#8b98b0',
            }
          : {
              colorBgContainer: '#ffffff',
              colorBgElevated: '#ffffff',
              colorBgLayout: '#f3f5f9',
              colorBorder: '#e2e8f0',
              colorPrimary: '#2f6bff',
              colorText: '#0f172a',
              colorTextSecondary: '#64748b',
            },
      }}
    >
      <HashRouter>
        <div className={`min-h-screen ${isDark ? 'bg-[#0b0e14] text-[#e5eaf3]' : 'bg-[#f3f5f9] text-[#0f172a]'}`}>
          <PullToRefresh />
          <AnimatedRoutes />
          <BottomMenu isDark={isDark} />
        </div>
      </HashRouter>
    </ConfigProvider>
  )
}

function PullToRefresh() {
  const location = useLocation()
  const start = useRef<number | null>(null)
  const distance = useRef(0)
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const reset = () => {
      start.current = null
      distance.current = 0
      setPull(0)
    }
    const begin = (event: TouchEvent) => {
      if (refreshing || window.scrollY > 0 || event.touches.length !== 1) return
      const target = event.target as Element
      if (target.closest('input, button, canvas, textarea, select')) return
      start.current = event.touches[0].clientY
    }
    const move = (event: TouchEvent) => {
      if (start.current === null || refreshing) return
      if (window.scrollY > 0 || event.touches.length !== 1) return reset()
      distance.current = Math.max(0, event.touches[0].clientY - start.current)
      setPull(Math.min(distance.current, 120))
    }
    const end = () => {
      const shouldRefresh = distance.current >= 80
      reset()
      if (!shouldRefresh) return
      setRefreshing(true)
      const detail = { pathname: location.pathname, handled: false, promises: [] as Promise<unknown>[] }
      window.dispatchEvent(new CustomEvent('gann:pull-refresh', { detail }))
      if (detail.handled) {
        void Promise.allSettled(detail.promises).finally(() => {
          window.setTimeout(() => setRefreshing(false), 300)
        })
      } else {
        window.location.reload()
      }
    }
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchmove', move, { passive: true })
    document.addEventListener('touchend', end)
    document.addEventListener('touchcancel', reset)
    return () => {
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', end)
      document.removeEventListener('touchcancel', reset)
    }
  }, [location.pathname, refreshing])

  if (!refreshing && pull < 15) return null
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-[60] flex justify-center">
      <span className="rounded-full border border-separator bg-surface/95 px-4 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-md">
        {refreshing ? '正在刷新…' : pull >= 80 ? '松开刷新' : '下拉刷新'}
      </span>
    </div>
  )
}

function AnimatedRoutes() {
  const location = useLocation()

  return (
    <div key={location.pathname} className="page-route">
      <Routes location={location}>
        <Route path="/" element={<SquareNineWebPage />} />
        <Route path="/kline" element={<KLineChartPage version={2} />} />
        <Route path="/kline-legacy" element={<KLineChartPage />} />
        <Route path="/kline-v2" element={<KLineChartPage version={2} />} />
        <Route path="/backtest" element={<BacktestComingSoonPage />} />
        <Route path="/intraday" element={<DeviceGate><IntradaySignalPage /></DeviceGate>} />
        <Route path="/statistics" element={<StatisticsPage />} />
        <Route path="/watchlist" element={<DeviceGate><WatchlistPage /></DeviceGate>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  )
}

function BottomMenu({ isDark }: { isDark: boolean }) {
  const location = useLocation()
  const navigate = useNavigate()

  return (
    <nav
      aria-label="主导航"
      className={`fixed inset-x-0 bottom-0 z-50 border-t pt-1 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur-xl ${
        isDark
          ? 'border-[#1f2838] bg-[#12161f]/95'
          : 'border-slate-200 bg-white/95'
      }`}
    >
      <div className="mx-auto grid h-[50px] max-w-xl grid-cols-5">
        {menuItems.map((item) => {
          const active = location.pathname === item.path
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? isDark
                    ? 'text-[#ff7a1a]'
                    : 'text-[#2f6bff]'
                  : isDark
                    ? 'text-[#7c889e] hover:text-[#e5eaf3]'
                    : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon icon={item.icon} className="block size-[18px] shrink-0" aria-hidden="true" />
              <span className="text-[10px] font-medium leading-none">{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}

export default App
