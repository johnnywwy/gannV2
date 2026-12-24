import {
  BellFilled,
  BellOutlined,
  SaveOutlined,
  SendOutlined,
} from '@ant-design/icons'
import { Button, Card, Empty, Radio, Space, Switch, Tag, message } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { saveKLineActiveSymbol } from '../utils/kLineStore'

const API_BASE = 'https://n1-longbridge.johnnywwy.com'
const PUSH_API = `${API_BASE}/api/push`
const INTRADAY_API = `${API_BASE}/api/intraday-signals`
const PERIOD_LABEL_MAP: Record<string, string> = {
  '1m': '1分钟',
  '3m': '3分钟',
  '5m': '5分钟',
  '15m': '15分钟',
}

interface ActiveSetup {
  direction: 'long' | 'short'
  entryPrice: number
  timestamp: string
}

interface SubscriptionState {
  symbol: string
  period: string
  barCount: number
  lastBarTimestamp: string | null
  lastEvaluatedBar: string | null
  activeSetup: ActiveSetup | null
}

interface RecentAlert {
  id: string
  symbol: string
  period: string
  type: string
  title: string
  body: string
  price?: number
  sentAt?: string
  barTimestamp?: string
  source?: string
  signalTimestamp?: string
  lmacd?: { diff: number; dea: number; macd: number; bottomBuy: number; topSell: number }
}

interface IntradayStatusData {
  enabled: boolean
  started: boolean
  reloading: boolean
  updatedAt: string | null
  watch?: {updatedAt?:string;stale:boolean;online:boolean;pending:string[];quota?:{used:number;total:number;capacity:number};waitForQuota?:string[];waitForSeed?:string[];waitForSubscription?:string[]}
  symbols: string[]
  periods: string[]
  tradeSessions: 'intraday' | 'all'
  ntpOnlyAfterLmacd: boolean
  barkConfigured: boolean
  webPush: {
    enabled: boolean
    publicKey: string | null
    subscriptionCount: number
  }
  subscriptions: SubscriptionState[]
  recentAlerts: RecentAlert[]
  errors: Array<{ symbol: string; period: string; message: string; at: string }>
}

function decodeApplicationServerKey(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replaceAll('-', '+').replaceAll('_', '/')
  const raw = window.atob(base64)
  return Uint8Array.from(raw, character => character.charCodeAt(0))
}

async function getSwRegistration() {
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  return navigator.serviceWorker.ready
}

function formatSymbolDisplay(symbol: string) {
  return String(symbol || '').replace(/\.(US|SH|SZ|HK)$/i, '')
}


function formatTime(iso: string | null | undefined) {
  if (!iso) return '-'
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export default function IntradaySignalPage() {
  const navigate = useNavigate()
  const [messageApi, contextHolder] = message.useMessage()

  const [, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [pushLoading, setPushLoading] = useState(false)
  const [status, setStatus] = useState<IntradayStatusData | null>(null)

  const [enabled, setEnabled] = useState(true)
  const [symbols, setSymbols] = useState<string[]>([])
  const [periods, setPeriods] = useState<string[]>(['1m'])
  const [tradeSessions, setTradeSessions] = useState<'intraday' | 'all'>('intraday')
  const [ntpOnlyAfterLmacd, setNtpOnlyAfterLmacd] = useState(true)

  const [pushSupported] = useState(
    () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  )
  const [pushSubscribed, setPushSubscribed] = useState(false)

  const applyStatus = useCallback((data: IntradayStatusData) => {
    setStatus(data)
    setEnabled(Boolean(data.enabled))
    setSymbols(Array.isArray(data.symbols) ? data.symbols : [])
    setPeriods(Array.isArray(data.periods) && data.periods.length ? data.periods : ['1m'])
    setTradeSessions(data.tradeSessions === 'all' ? 'all' : 'intraday')
    setNtpOnlyAfterLmacd(Boolean(data.ntpOnlyAfterLmacd))
  }, [])

  const fetchStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const res = await fetch(`${INTRADAY_API}/status`, { cache: 'no-store' })
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(json.message || '加载状态失败')
        applyStatus(json.data)
      } catch (err) {
        if (!silent) {
          messageApi.error(err instanceof Error ? err.message : '无法连接日内监控服务')
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [applyStatus, messageApi]
  )

  useEffect(() => {
    void fetchStatus(false)
  }, [fetchStatus])

  useEffect(() => {
    if (!status?.started) return
    let pending: AbortController | undefined
    const refresh = async () => {
      if (document.hidden || pending) return
      const controller = new AbortController()
      pending = controller
      const timeout = window.setTimeout(() => controller.abort(), 15000)
      try {
        const response = await fetch(`${INTRADAY_API}/status`, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) return
        const result = await response.json()
        if (result.success && !controller.signal.aborted) {
          const data: IntradayStatusData = result.data
          setSymbols(data.symbols)
          setStatus(previous => previous && previous.updatedAt === data.updatedAt
            ? { ...previous, watch:data.watch, subscriptions: data.subscriptions, recentAlerts: data.recentAlerts, errors: data.errors }
            : previous)
        }
      } catch (error) {
        if (!controller.signal.aborted) console.warn('日内记录刷新失败', error)
      } finally {
        window.clearTimeout(timeout)
        pending = undefined
      }
    }
    const interval = window.setInterval(refresh, 10000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      pending?.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [status?.started, status?.updatedAt])

  useEffect(() => {
    const onPullRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ handled: boolean; promises: Promise<unknown>[] }>).detail
      if (!detail) return
      detail.handled = true
      detail.promises.push(fetchStatus(true))
    }
    window.addEventListener('gann:pull-refresh', onPullRefresh)
    return () => window.removeEventListener('gann:pull-refresh', onPullRefresh)
  }, [fetchStatus])

  useEffect(() => {
    if (!pushSupported) return
    void getSwRegistration()
      .then(reg => reg.pushManager.getSubscription())
      .then(sub => setPushSubscribed(Boolean(sub)))
      .catch(() => setPushSubscribed(false))
  }, [pushSupported])

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch(`${INTRADAY_API}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          periods,
          tradeSessions,
          ntpOnlyAfterLmacd,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.message || '保存失败')
      applyStatus(json.data)
      messageApi.success('配置已保存并立即生效')
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleEnablePush = async () => {
    setPushLoading(true)
    try {
      const configRes = await fetch(`${PUSH_API}/config`, { cache: 'no-store' })
      const configJson = await configRes.json()
      if (!configRes.ok || !configJson?.data?.publicKey) throw new Error('后端推送未启用')

      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('未获得系统通知权限')

      const reg = await getSwRegistration()
      const existing = await reg.pushManager.getSubscription()
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(configJson.data.publicKey),
        }))

      const saveRes = await fetch(`${PUSH_API}/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), platform: navigator.platform }),
      })
      if (!saveRes.ok) throw new Error('保存本机推送订阅失败')

      setPushSubscribed(true)
      messageApi.success('本机推送已开启，将自动接收日内提醒')
      await fetchStatus(true)
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : '开启推送失败')
    } finally {
      setPushLoading(false)
    }
  }

  const handleTestPush = async () => {
    setPushLoading(true)
    try {
      let endpoint: string | null = null
      if (pushSupported) {
        const reg = await getSwRegistration()
        const sub = await reg.pushManager.getSubscription()
        endpoint = sub?.endpoint || null
      }
      const res = await fetch(`${INTRADAY_API}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: symbols[0] || 'SPY.US',
          period: periods[0] || '1m',
          endpoint,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.message || '测试推送失败')
      const sent = (json.data?.webPush?.sent || 0) + (json.data?.bark?.sent || 0)
      if (sent > 0) {
        messageApi.success('日内测试提醒已发送，请查看手机/电脑通知')
      } else {
        messageApi.warning('未找到有效的推送订阅设备，请先点击「开启本机推送」')
      }
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : '测试推送失败')
    } finally {
      setPushLoading(false)
    }
  }

  const openKline = (symbol: string) => {
    saveKLineActiveSymbol({ ticker: symbol })
    navigate('/kline')
  }

  return (
    <div className="mx-auto max-w-4xl px-4 pt-4 pb-20">
      {contextHolder}

      <div className="mb-4">
        <h1 className="text-xl font-semibold text-foreground">日内信号提醒</h1>
        <p className="text-xs text-muted">
          收线确认触发 · LMACD 底部买入开仓 · NTP 卖1/卖2、LMACD 顶部卖出出场
        </p>
      </div>

      <Space direction="vertical" size="middle" className="w-full">
        <Card
          size="small"
          title="本机推送订阅"
          extra={
            <Tag color={status?.webPush?.subscriptionCount ? 'green' : 'default'}>
              已绑定 {status?.webPush?.subscriptionCount ?? 0} 台设备
            </Tag>
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-muted">
              {pushSupported
                ? pushSubscribed
                  ? '当前设备已开启推送，触发日内信号后将直接弹出系统通知。'
                  : '点击右侧按钮授权本机接收日内实时信号通知。'
                : 'iPhone 请先用 Safari 将本站「添加到主屏幕」，再从主屏幕打开并开启推送。'}
            </div>
            <Space>
              {!pushSubscribed && (
                <Button
                  type="primary"
                  icon={<BellOutlined />}
                  disabled={!pushSupported}
                  loading={pushLoading}
                  onClick={() => void handleEnablePush()}
                >
                  开启本机推送
                </Button>
              )}
              <Button
                icon={pushSubscribed ? <SendOutlined /> : <BellFilled />}
                loading={pushLoading}
                onClick={() => void handleTestPush()}
              >
                发送日内测试推送
              </Button>
            </Space>
          </div>
        </Card>

        <Card
          size="small"
          title="日内监控设置"
          extra={
            <Space>
              <span className="text-xs text-muted">总开关</span>
              <Switch checked={enabled} onChange={setEnabled} checkedChildren="开" unCheckedChildren="关" />
            </Space>
          }
        >
          <Space direction="vertical" size="middle" className="w-full">
            <div>
              <div className="mb-2 font-medium">富途美股自选 · 1 分钟</div>
              <div className="flex flex-wrap gap-2">
                <Tag color="blue">符合条件 {symbols.length}</Tag>
                <Tag color={status?.watch?.online ? 'green' : 'orange'}>{status?.watch?.online ? '已接入 ' + status.subscriptions.length : '行情未连接'}</Tag>
                {!!status?.watch?.pending.length && <Tag color="orange">待接入 {status.watch.pending.length}</Tag>}
              </div>
              <p className="my-2 text-xs text-muted">在富途增删自选后自动同步。只监控美股正股和普通 ETF，盘前、盘中、盘后分段计算。</p>
              {status?.watch?.quota && <p className="mb-2 text-xs text-muted">实时额度已用 {status.watch.quota.used}/{status.watch.quota.total} · 等名额 {status.watch.waitForQuota?.length} · 等订阅 {status.watch.waitForSubscription?.length} · 等 K 线 {status.watch.waitForSeed?.length}</p>}
              {status?.watch?.stale && <p className="mb-2 text-amber-500">自选同步超时，当前为上次成功同步的名单</p>}
              {status?.watch?.updatedAt && <p className="text-xs text-muted">自选更新于 {formatTime(status.watch.updatedAt)}</p>}
              {!!status?.watch?.pending.length && <details className="mt-2"><summary className="cursor-pointer">待接入名单</summary><div className="mt-2 flex flex-wrap gap-1">{status.watch.pending.map(s=><Tag key={s}>{formatSymbolDisplay(s)}</Tag>)}</div></details>}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="mb-1.5 text-xs font-medium text-foreground">交易时段</div>
                <Radio.Group
                  value={tradeSessions}
                  onChange={e => setTradeSessions(e.target.value)}
                  optionType="button"
                  buttonStyle="solid"
                  size="small"
                >
                  <Radio.Button value="intraday">仅盘中</Radio.Button>
                  <Radio.Button value="all">三段独立</Radio.Button>
                </Radio.Group>
              </div>

              <div className="flex items-center gap-2">
                <Switch checked={ntpOnlyAfterLmacd} onChange={setNtpOnlyAfterLmacd} />
                <span className="text-xs text-foreground">
                  NTP 跟踪仅在 LMACD 信号后开启
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-separator/50 pt-3">
              <span className="text-xs text-muted">
                {status?.updatedAt ? `上次保存：${formatTime(status.updatedAt)}` : '当前使用默认配置'}
              </span>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                onClick={() => void handleSave()}
              >
                保存并立即生效
              </Button>
            </div>
          </Space>
        </Card>

        <Card
          size="small"
          title={`实时订阅状态（${status?.subscriptions?.length ?? 0} 个通道运行中）`}
        >
          {status?.subscriptions?.length ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {status.subscriptions.map(item => (
                <div
                  key={`${item.symbol}-${item.period}`}
                  onClick={() => openKline(item.symbol)}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-separator/60 px-3 py-2 text-xs transition hover:border-accent"
                >
                  <div>
                    <div className="font-medium text-foreground">
                      {formatSymbolDisplay(item.symbol)}
                      <Tag className="ml-1.5">{PERIOD_LABEL_MAP[item.period] || item.period}</Tag>
                    </div>
                    <div className="text-muted">
                      预热 {item.barCount} 根 · 最新 {formatTime(item.lastBarTimestamp)}
                    </div>
                  </div>
                  <div className="text-right">
                    {item.activeSetup ? (
                      <Tag color={item.activeSetup.direction === 'long' ? 'green' : 'red'}>
                        {item.activeSetup.direction === 'long' ? '做多跟踪' : '做空跟踪'} $
                        {item.activeSetup.entryPrice.toFixed(2)}
                      </Tag>
                    ) : (
                      <Tag>等待 LMACD</Tag>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty description={enabled ? '正在建立实时订阅...' : '日内监控已暂停'} />
          )}
        </Card>

        {(() => {
          const recentAlerts = (status?.recentAlerts ?? []).filter(alert =>
            !alert.sentAt || Date.parse(alert.sentAt) >= Date.now() - 86400000
          )
          return (
            <Card size="small" title={`近 24 小时日内提醒记录（${recentAlerts.length} 条）`}>
              {recentAlerts.length ? (
                <div className="space-y-2">
                  {recentAlerts.map(alert => {
                    const isLmacd = alert.type.startsWith('lmacd_')
                    const barStart = Date.parse(alert.barTimestamp ?? '')
                    const closeTime = isLmacd && alert.period === '1m' && Number.isFinite(barStart)
                      ? alert.signalTimestamp ?? new Date(barStart + 60000).toISOString()
                      : null
                    const isNtp = alert.type.startsWith('ntp_')
                    const sourceTag = isLmacd ? (
                      <Tag color={alert.type === 'lmacd_bottom_buy' ? 'green' : 'red'}>LMACD</Tag>
                    ) : isNtp ? (
                      <Tag color="orange">NTP</Tag>
                    ) : (
                      <Tag>提醒</Tag>
                    )
                    return (
                      <div
                        key={alert.id}
                        onClick={() => openKline(alert.symbol)}
                        className="cursor-pointer rounded-lg border border-separator/60 px-3 py-2 transition hover:border-accent"
                      >
                        <div className="flex items-center justify-between gap-2 text-sm font-medium text-foreground">
                          <span className="flex items-center gap-1.5">
                            {sourceTag}
                            <Tag>{PERIOD_LABEL_MAP[alert.period] || alert.period}</Tag>
                            <span>{alert.title}</span>
                          </span>
                          <span className="text-xs font-normal text-muted">记录 {formatTime(alert.sentAt)}</span>
                        </div>
                        <div className="mt-1 text-xs text-muted">
                          {closeTime
                            ? `${alert.source === 'futu-opend' ? '富途' : '旧源，未按富途核验'} · LMACD ${alert.type === 'lmacd_bottom_buy' ? '底部买入' : '顶部卖出'} · 北京收线 ${formatTime(closeTime)}`
                            : alert.body}
                        </div>
                        {alert.lmacd && (
                          <div className="mt-1 text-xs text-muted">
                            DIFF {alert.lmacd.diff.toFixed(3)} · DEA {alert.lmacd.dea.toFixed(3)} · MACD {alert.lmacd.macd.toFixed(3)}
                            {' · '}底买信号 {alert.lmacd.bottomBuy} · 顶卖信号 {alert.lmacd.topSell}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <Empty description="今日暂无触发记录，出现收线确认信号后会显示在这里" />
              )}
            </Card>
          )
        })()}
      </Space>
    </div>
  )
}
