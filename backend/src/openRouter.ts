import type { AIBriefing, CandidateSignal, Hotspot, HotspotAnalysis, RiskLevel, Sentiment, Trend } from './types.js'

const baseUrl = process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1'
const configuredModel = process.env.OPENROUTER_MODEL ?? 'openai/gpt-4o-mini'
const fallbackModels = (
  process.env.OPENROUTER_FALLBACK_MODELS ??
  'qwen/qwen-2.5-72b-instruct,mistralai/mistral-small-3.2-24b-instruct,deepseek/deepseek-chat-v3-0324'
)
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)

interface OpenRouterMessage {
  role: 'system' | 'user'
  content: string
}

interface OpenRouterResponse {
  choices?: Array<{
    message?: {
      content?: string
    }
  }>
}

function getCandidateModels() {
  return Array.from(new Set([configuredModel, ...fallbackModels]))
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function inferTrend(score: number): Trend {
  if (score >= 78) {
    return 'up'
  }
  if (score >= 48) {
    return 'steady'
  }
  return 'down'
}

function inferRiskLevel(score: number): RiskLevel {
  if (score >= 85) {
    return 'high'
  }
  if (score >= 60) {
    return 'medium'
  }
  return 'low'
}

function normalizeTrend(value: string | undefined): Trend {
  const lowered = value?.toLowerCase() ?? ''
  if (lowered.includes('up')) {
    return 'up'
  }
  if (lowered.includes('steady') || lowered.includes('stable') || lowered.includes('flat')) {
    return 'steady'
  }
  if (lowered.includes('down')) {
    return 'down'
  }
  return 'steady'
}

function normalizeSentiment(value: string | undefined): Sentiment {
  const lowered = value?.toLowerCase() ?? ''
  if (lowered.includes('positive')) {
    return 'positive'
  }
  if (lowered.includes('negative')) {
    return 'negative'
  }
  return 'neutral'
}

function normalizeRiskLevel(value: string | undefined): RiskLevel {
  const lowered = value?.toLowerCase() ?? ''
  if (lowered.includes('high')) {
    return 'high'
  }
  if (lowered.includes('medium') || lowered.includes('moderate')) {
    return 'medium'
  }
  return 'low'
}

function parseJsonContent(content: string): unknown {
  const cleaned = content.replace(/```json|```/gi, '').trim()
  return JSON.parse(cleaned)
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value
      .split(/\n|,|;|、/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return []
}

function inferSentiment(text: string): Sentiment {
  const lowered = text.toLowerCase()
  if (/risk|warning|problem|issue|concern|privacy|incident/.test(lowered)) {
    return 'negative'
  }
  if (/launch|growth|rise|best|improve|success|ship/.test(lowered)) {
    return 'positive'
  }
  return 'neutral'
}

function inferCategory(text: string): string {
  const lowered = text.toLowerCase()
  if (/agent|openrouter|llm|model|ai/.test(lowered)) {
    return 'AI'
  }
  if (/browser|notification|privacy|policy/.test(lowered)) {
    return 'Product'
  }
  if (/startup|indie|founder|saas/.test(lowered)) {
    return 'Startup'
  }
  if (/x |twitter|tweet/.test(lowered)) {
    return 'Social'
  }
  return 'General'
}

function pickTags(signal: CandidateSignal): string[] {
  const tokens = new Set<string>()
  signal.query
    .split(/\s+/)
    .filter(Boolean)
    .forEach((item) => tokens.add(item))

  inferCategory(`${signal.title} ${signal.summary}`) !== 'General' &&
    tokens.add(inferCategory(`${signal.title} ${signal.summary}`))

  return Array.from(tokens).slice(0, 4)
}

function buildFallbackAnalysis(signal: CandidateSignal): HotspotAnalysis {
  const momentum = signal.metrics.likes + signal.metrics.replies * 2 + signal.metrics.shares * 3
  const reach = Math.round(signal.metrics.views / 100)
  const baseScore = clamp(42 + momentum + reach, 35, 98)
  const sentiment = inferSentiment(`${signal.title} ${signal.summary}`)
  const category = inferCategory(`${signal.title} ${signal.summary}`)

  return {
    title: signal.title,
    summary: signal.summary.slice(0, 140),
    category,
    tags: pickTags(signal),
    heatScore: baseScore,
    trend: inferTrend(baseScore),
    sentiment,
    riskLevel: inferRiskLevel(baseScore + (sentiment === 'negative' ? 8 : 0)),
    reason: `基于互动量、可见度和关键词 ${signal.query} 的启发式评估结果。`,
  }
}

async function requestJsonObject(messages: OpenRouterMessage[]): Promise<unknown | null> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    return null
  }

  for (const model of getCandidateModels()) {
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          response_format: { type: 'json_object' },
        }),
      })

      if (!response.ok) {
        continue
      }

      const data = (await response.json()) as OpenRouterResponse
      const content = data.choices?.[0]?.message?.content
      if (!content) {
        continue
      }

      return parseJsonContent(content)
    } catch {
      continue
    }
  }

  return null
}

function buildFallbackBriefing(hotspots: Hotspot[]): AIBriefing {
  const top = hotspots.slice(0, 3)

  return {
    summary: `当前最值得关注的主题集中在 ${top.map((item) => item.category).join('、')}，热点整体偏向技术工具与产品策略，适合继续观察传播速度和风险信号。`,
    recommendedFocus: top.map((item) => item.title),
    watchouts: hotspots
      .filter((item) => item.riskLevel !== 'low')
      .slice(0, 3)
      .map((item) => `${item.title}：风险等级 ${item.riskLevel}`),
  }
}

export async function analyzeCandidates(candidates: CandidateSignal[]): Promise<HotspotAnalysis[]> {
  if (!process.env.OPENROUTER_API_KEY) {
    return candidates.map(buildFallbackAnalysis)
  }

  const messages: OpenRouterMessage[] = [
    {
      role: 'system',
      content:
        '你是热点监控分析助手。请返回一个 JSON 对象，只有一个字段 analyses。analyses 是数组，长度必须与输入候选信号完全一致。每个元素必须包含 title, summary, category, tags, heatScore, trend, sentiment, riskLevel, reason。trend 只能是 up/steady/down，sentiment 只能是 positive/neutral/negative，riskLevel 只能是 low/medium/high。heatScore 必须是 0 到 100 的数字。',
    },
    {
      role: 'user',
      content: JSON.stringify(
        candidates.map((item) => ({
          title: item.title,
          summary: item.summary,
          sourceType: item.sourceType,
          sourceName: item.sourceName,
          query: item.query,
          metrics: item.metrics,
          publishedAt: item.publishedAt,
        })),
      ),
    },
  ]

  const payload = (await requestJsonObject(messages)) as { analyses?: Array<Partial<HotspotAnalysis>> } | null
  if (!payload?.analyses || payload.analyses.length !== candidates.length) {
    return candidates.map(buildFallbackAnalysis)
  }

  return payload.analyses.map((item, index) => ({
    title: item.title?.trim() || candidates[index]?.title || 'Untitled',
    summary: item.summary?.trim() || candidates[index]?.summary || 'No summary',
    category: item.category?.trim() || inferCategory(`${candidates[index]?.title} ${candidates[index]?.summary}`),
    tags: item.tags?.filter(Boolean).slice(0, 6) || pickTags(candidates[index]!),
    heatScore: clamp(Math.round(Number(item.heatScore ?? 50)), 0, 100),
    trend: normalizeTrend(item.trend),
    sentiment: normalizeSentiment(item.sentiment),
    riskLevel: normalizeRiskLevel(item.riskLevel),
    reason: item.reason?.trim() || `AI 已分析关键词 ${candidates[index]?.query} 的候选信号。`,
  }))
}

export async function generateBriefing(hotspots: Hotspot[]): Promise<AIBriefing> {
  if (!process.env.OPENROUTER_API_KEY) {
    return buildFallbackBriefing(hotspots)
  }

  const messages: OpenRouterMessage[] = [
    {
      role: 'system',
      content:
        '你是热点监控分析助手。请返回一个 JSON 对象，字段必须且只能是 summary, recommendedFocus, watchouts。',
    },
    {
      role: 'user',
      content: JSON.stringify(
        hotspots.map((item) => ({
          title: item.title,
          summary: item.summary,
          category: item.category,
          heatScore: item.heatScore,
          trend: item.trend,
          riskLevel: item.riskLevel,
        })),
      ),
    },
  ]

  const payload = (await requestJsonObject(messages)) as Partial<AIBriefing> | null
  if (!payload?.summary || !payload.recommendedFocus || !payload.watchouts) {
    return buildFallbackBriefing(hotspots)
  }

  return {
    summary: payload.summary,
    recommendedFocus: toStringArray(payload.recommendedFocus).slice(0, 5),
    watchouts: toStringArray(payload.watchouts).slice(0, 5),
  }
}
