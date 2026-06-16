import { useEffect, useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import './App.css'

type RiskLevel = 'low' | 'medium' | 'high'
type Trend = 'up' | 'steady' | 'down'

interface DashboardMetric {
  label: string
  value: string
  delta: string
}

interface Hotspot {
  id: string
  title: string
  summary: string
  category: string
  tags: string[]
  sourceType: string
  sourceName: string
  sourceUrl: string
  heatScore: number
  velocity: number
  mentions: number
  sentiment: 'positive' | 'neutral' | 'negative'
  trend: Trend
  riskLevel: RiskLevel
  updatedAt: string
}

interface AlertItem {
  id: string
  title: string
  rule: string
  level: RiskLevel
  triggeredAt: string
}

interface SourceShare {
  label: string
  value: number
}

interface AIBriefing {
  summary: string
  recommendedFocus: string[]
  watchouts: string[]
}

interface DashboardPayload {
  refreshedAt: string
  metrics: DashboardMetric[]
  hotspots: Hotspot[]
  sourceShares: SourceShare[]
  alerts: AlertItem[]
  aiBriefing: AIBriefing
}

const trendData = [
  { time: '08:00', heat: 38 },
  { time: '10:00', heat: 56 },
  { time: '12:00', heat: 61 },
  { time: '14:00', heat: 83 },
  { time: '16:00', heat: 74 },
  { time: '18:00', heat: 96 },
]

const sourceColors = ['#46e0ff', '#8b5cf6', '#f97316', '#22c55e']

function formatRelativeTime(iso: string) {
  const diffMinutes = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return `${diffMinutes} 分钟前`
}

function App() {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const highRiskCount = useMemo(
    () => dashboard?.hotspots.filter((item) => item.riskLevel === 'high').length ?? 0,
    [dashboard],
  )

  async function refreshDashboard() {
    setRefreshing(true)
    setError(null)

    try {
      const response = await fetch('/api/refresh')
      if (!response.ok) {
        throw new Error('刷新失败')
      }
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : '刷新失败')
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    let active = true

    const fetchDashboard = async () => {
      try {
        const response = await fetch('/api/dashboard')
        if (!response.ok) {
          throw new Error('获取看板数据失败')
        }

        const payload = (await response.json()) as DashboardPayload
        if (active) {
          setDashboard(payload)
          setError(null)
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : '加载失败')
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    void fetchDashboard()

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!('EventSource' in window)) {
      return
    }

    const stream = new EventSource('/api/stream')
    stream.addEventListener('dashboard', (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as DashboardPayload
      setDashboard(payload)

      if ('Notification' in window && Notification.permission === 'granted') {
        const topHotspot = payload.hotspots[0]
        if (topHotspot) {
          new Notification('发现热点更新', {
            body: `${topHotspot.title} | 热度 ${topHotspot.heatScore}`,
          })
        }
      }
    })

    stream.onerror = () => {
      stream.close()
    }

    return () => {
      stream.close()
    }
  }, [])

  async function requestNotificationPermission() {
    if (!('Notification' in window)) {
      return
    }

    await Notification.requestPermission()
  }

  const topHotspot = dashboard?.hotspots[0]

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">Jenkiin Hot Monitor</p>
          <h1>多源热点雷达台</h1>
          <p className="hero-description">
            从网页公开信息和 X 数据中提取候选信号，交给 OpenRouter 做摘要、分类和热度识别，再以实时态势看板呈现。
          </p>
          <div className="hero-actions">
            <button type="button" className="primary-button" onClick={() => void refreshDashboard()}>
              {refreshing ? '正在刷新...' : '手动刷新热点'}
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => void requestNotificationPermission()}
            >
              开启浏览器通知
            </button>
          </div>
          <div className="hero-tags">
            <span>多源采集</span>
            <span>OpenRouter AI</span>
            <span>SSE 实时推送</span>
            <span>邮件通知预留</span>
          </div>
        </div>

        <div className="signal-card">
          <div className="signal-grid" />
          <div className="signal-ring ring-a" />
          <div className="signal-ring ring-b" />
          <div className="signal-ring ring-c" />
          <div className="signal-core">
            <span>热点核心</span>
            <strong>{topHotspot?.heatScore ?? '--'}</strong>
          </div>
          <div className="signal-points">
            {(dashboard?.hotspots ?? []).slice(0, 4).map((item) => (
              <div
                key={item.id}
                className={`signal-point signal-${item.riskLevel}`}
                style={{ ['--signal-position' as string]: `${16 + item.heatScore / 2}%` }}
              >
                {item.category}
              </div>
            ))}
          </div>
        </div>
      </section>

      {error ? <div className="status-banner error">{error}</div> : null}
      {loading ? <div className="status-banner">正在连接后端并同步热点数据...</div> : null}

      <section className="metrics-grid">
        {(dashboard?.metrics ?? []).map((metric) => (
          <article key={metric.label} className="metric-card">
            <p>{metric.label}</p>
            <strong>{metric.value}</strong>
            <span>{metric.delta}</span>
          </article>
        ))}
        <article className="metric-card accent">
          <p>高风险热点</p>
          <strong>{highRiskCount}</strong>
          <span>浏览器和邮件通知优先触达</span>
        </article>
      </section>

      <section className="content-grid">
        <section className="left-column">
          <article className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">实时热点流</p>
                <h2>候选热点</h2>
              </div>
              <span className="panel-meta">最近刷新 {dashboard ? formatRelativeTime(dashboard.refreshedAt) : '--'}</span>
            </div>
            <div className="hotspot-list">
              {(dashboard?.hotspots ?? []).map((item) => (
                <a
                  key={item.id}
                  className="hotspot-card"
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <div className="hotspot-topline">
                    <span className="category-chip">{item.category}</span>
                    <span className={`risk-chip risk-${item.riskLevel}`}>{item.riskLevel}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.summary}</p>
                  <div className="hotspot-meta">
                    <span>{item.sourceName}</span>
                    <span>热度 {item.heatScore}</span>
                    <span>提及 {item.mentions}</span>
                    <span>{formatRelativeTime(item.updatedAt)}</span>
                  </div>
                  <div className="tag-row">
                    {item.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                </a>
              ))}
            </div>
          </article>
        </section>

        <section className="center-column">
          <article className="panel trend-panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">趋势态势</p>
                <h2>热点波形</h2>
              </div>
            </div>
            <div className="chart-shell">
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={trendData}>
                  <defs>
                    <linearGradient id="heatFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="#46e0ff" stopOpacity={0.8} />
                      <stop offset="100%" stopColor="#46e0ff" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(123, 138, 170, 0.15)" vertical={false} />
                  <XAxis dataKey="time" stroke="#7f8ba8" tickLine={false} axisLine={false} />
                  <YAxis stroke="#7f8ba8" tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: '#07101f',
                      border: '1px solid rgba(70, 224, 255, 0.2)',
                      borderRadius: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="heat"
                    stroke="#46e0ff"
                    strokeWidth={3}
                    fill="url(#heatFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </article>

          <article className="panel briefing-panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">AI 研判</p>
                <h2>OpenRouter 输出</h2>
              </div>
            </div>
            <p className="briefing-summary">{dashboard?.aiBriefing.summary}</p>
            <div className="briefing-columns">
              <div>
                <h3>建议关注</h3>
                <ul>
                  {(dashboard?.aiBriefing.recommendedFocus ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>风险观察</h3>
                <ul>
                  {(dashboard?.aiBriefing.watchouts ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </article>
        </section>

        <section className="right-column">
          <article className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">来源占比</p>
                <h2>信号来源</h2>
              </div>
            </div>
            <div className="chart-shell small">
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={dashboard?.sourceShares ?? []}
                    dataKey="value"
                    innerRadius={58}
                    outerRadius={86}
                    paddingAngle={3}
                  >
                    {(dashboard?.sourceShares ?? []).map((entry, index) => (
                      <Cell key={entry.label} fill={sourceColors[index % sourceColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: '#07101f',
                      border: '1px solid rgba(70, 224, 255, 0.2)',
                      borderRadius: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="source-legend">
              {(dashboard?.sourceShares ?? []).map((item, index) => (
                <div key={item.label} className="legend-row">
                  <span className="legend-dot" style={{ background: sourceColors[index % sourceColors.length] }} />
                  <span>{item.label}</span>
                  <strong>{item.value}%</strong>
                </div>
              ))}
            </div>
          </article>

          <article className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">规则命中</p>
                <h2>告警流</h2>
              </div>
            </div>
            <div className="alert-list">
              {(dashboard?.alerts ?? []).map((item) => (
                <div key={item.id} className="alert-card">
                  <div className="alert-title-row">
                    <strong>{item.title}</strong>
                    <span className={`risk-chip risk-${item.level}`}>{item.level}</span>
                  </div>
                  <p>{item.rule}</p>
                  <span>{formatRelativeTime(item.triggeredAt)}</span>
                </div>
              ))}
            </div>
          </article>
        </section>
      </section>
    </main>
  )
}

export default App
