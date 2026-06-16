export type SourceType = 'web' | 'twitter' | 'rss'
export type Trend = 'up' | 'steady' | 'down'
export type RiskLevel = 'low' | 'medium' | 'high'
export type Sentiment = 'positive' | 'neutral' | 'negative'

export interface CandidateSignal {
  id: string
  title: string
  summary: string
  sourceType: SourceType
  sourceName: string
  sourceUrl: string
  query: string
  publishedAt: string
  metrics: {
    likes: number
    replies: number
    shares: number
    views: number
  }
}

export interface Hotspot {
  id: string
  title: string
  summary: string
  category: string
  tags: string[]
  sourceType: SourceType
  sourceName: string
  sourceUrl: string
  query: string
  heatScore: number
  velocity: number
  mentions: number
  sentiment: Sentiment
  trend: Trend
  riskLevel: RiskLevel
  updatedAt: string
}

export interface HotspotAnalysis {
  title: string
  summary: string
  category: string
  tags: string[]
  heatScore: number
  trend: Trend
  sentiment: Sentiment
  riskLevel: RiskLevel
  reason: string
}

export interface DashboardMetric {
  label: string
  value: string
  delta: string
}

export interface SourceShare {
  label: string
  value: number
}

export interface AlertItem {
  id: string
  title: string
  rule: string
  level: RiskLevel
  triggeredAt: string
}

export interface AIBriefing {
  summary: string
  recommendedFocus: string[]
  watchouts: string[]
}

export interface DashboardPayload {
  refreshedAt: string
  metrics: DashboardMetric[]
  hotspots: Hotspot[]
  sourceShares: SourceShare[]
  alerts: AlertItem[]
  aiBriefing: AIBriefing
}
