import { mockAlerts, mockHotspots, mockMetrics, mockSourceShares } from './mockData.js'
import { analyzeCandidates, generateBriefing } from './openRouter.js'
import type {
  AlertItem,
  CandidateSignal,
  DashboardMetric,
  DashboardPayload,
  Hotspot,
  SourceShare,
} from './types.js'

function normalizeTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
}

function truncate(text: string, maxLength: number) {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}...`
}

function dedupeSignals(signals: CandidateSignal[]): CandidateSignal[] {
  const map = new Map<string, CandidateSignal>()

  for (const signal of signals) {
    const key = normalizeTitle(signal.title) || signal.sourceUrl
    if (!key) {
      continue
    }

    const existing = map.get(key)
    if (!existing) {
      map.set(key, signal)
      continue
    }

    const existingScore =
      existing.metrics.likes + existing.metrics.replies + existing.metrics.shares + existing.metrics.views
    const nextScore = signal.metrics.likes + signal.metrics.replies + signal.metrics.shares + signal.metrics.views

    if (nextScore > existingScore) {
      map.set(key, signal)
    }
  }

  return Array.from(map.values())
}

function rankSignal(signal: CandidateSignal): number {
  const engagement =
    signal.metrics.likes * 3 +
    signal.metrics.replies * 4 +
    signal.metrics.shares * 5 +
    Math.round(signal.metrics.views / 100)

  const sourceBonus = signal.sourceType === 'twitter' ? 35 : 5
  return engagement + sourceBonus
}

function buildSourceShares(hotspots: Hotspot[]): SourceShare[] {
  const counts = hotspots.reduce<Map<string, number>>((acc, item) => {
    const label = item.sourceType === 'twitter' ? 'Twitter/X' : item.sourceType === 'web' ? '网页抓取' : '其他'
    acc.set(label, (acc.get(label) ?? 0) + 1)
    return acc
  }, new Map())

  const total = hotspots.length || 1
  return Array.from(counts.entries()).map(([label, value]) => ({
    label,
    value: Math.round((value / total) * 100),
  }))
}

function buildMetrics(hotspots: Hotspot[], keywordCount: number): DashboardMetric[] {
  const alertCount = hotspots.filter((item) => item.riskLevel === 'high').length
  const avgScore =
    hotspots.length > 0
      ? (hotspots.reduce((total, item) => total + item.heatScore, 0) / hotspots.length).toFixed(1)
      : '0'

  return [
    { label: '监控词条', value: String(keywordCount), delta: '来自配置关键词' },
    { label: '候选热点', value: String(hotspots.length), delta: '多源聚合去重后' },
    { label: '高优先级告警', value: String(alertCount), delta: '命中规则后可通知' },
    { label: '平均热度', value: avgScore, delta: '基于 AI 与规则打分' },
  ]
}

function buildAlerts(hotspots: Hotspot[]): AlertItem[] {
  return hotspots
    .filter((item) => item.riskLevel === 'high' || item.heatScore >= 88 || item.velocity >= 18)
    .slice(0, 6)
    .map((item, index) => ({
      id: `alert-${item.id}-${index}`,
      title: item.title,
      rule:
        item.riskLevel === 'high'
          ? '风险等级达到 high'
          : item.heatScore >= 88
            ? '热度分超过 88'
            : '传播速度超过阈值',
      level: item.riskLevel === 'high' ? 'high' : item.heatScore >= 88 ? 'high' : 'medium',
      triggeredAt: item.updatedAt,
    }))
}

function buildFallbackPayload(): DashboardPayload {
  const refreshedAt = new Date().toISOString()
  return {
    refreshedAt,
    metrics: mockMetrics,
    hotspots: mockHotspots.map((item) => ({ ...item, updatedAt: refreshedAt })),
    sourceShares: mockSourceShares,
    alerts: mockAlerts,
    aiBriefing: {
      summary: '当前仍在使用内置演示数据，因为外部采集结果为空或全部失败。',
      recommendedFocus: mockHotspots.slice(0, 3).map((item) => item.title),
      watchouts: ['请检查 OpenRouter、twitterapi.io 或网络抓取链路是否已配置。'],
    },
  }
}

export async function buildDashboardFromSignals(
  signals: CandidateSignal[],
  keywords: string[],
): Promise<DashboardPayload> {
  const refinedSignals = dedupeSignals(signals)
    .sort((a, b) => rankSignal(b) - rankSignal(a))
    .slice(0, 18)
  if (refinedSignals.length === 0) {
    return buildFallbackPayload()
  }

  const analyses = await analyzeCandidates(refinedSignals)
  const refreshedAt = new Date().toISOString()

  const hotspots: Hotspot[] = refinedSignals
    .map((signal, index) => {
      const analysis = analyses[index]
      const mentions =
        signal.sourceType === 'twitter'
          ? signal.metrics.likes + signal.metrics.replies + signal.metrics.shares
          : Math.max(12, Math.round(analysis.heatScore * 2.6))

      return {
        id: signal.id,
        title: analysis.title || truncate(signal.title, 96),
        summary: analysis.summary || truncate(signal.summary, 120),
        category: analysis.category || 'General',
        tags: analysis.tags?.length ? analysis.tags : [signal.query],
        sourceType: signal.sourceType,
        sourceName: signal.sourceName,
        sourceUrl: signal.sourceUrl,
        query: signal.query,
        heatScore: analysis.heatScore,
        velocity: Math.max(1, Math.round((analysis.heatScore + signal.metrics.shares) / 5)),
        mentions,
        sentiment: analysis.sentiment,
        trend: analysis.trend,
        riskLevel: analysis.riskLevel,
        updatedAt: refreshedAt,
      }
    })
    .sort((a, b) => b.heatScore - a.heatScore)

  const sourceShares = buildSourceShares(hotspots)
  const metrics = buildMetrics(hotspots, keywords.length)
  const alerts = buildAlerts(hotspots)
  const aiBriefing = await generateBriefing(hotspots)

  return {
    refreshedAt,
    metrics,
    hotspots,
    sourceShares,
    alerts,
    aiBriefing,
  }
}
