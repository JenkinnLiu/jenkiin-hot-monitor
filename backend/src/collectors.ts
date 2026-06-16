import * as cheerio from 'cheerio'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import type { CandidateSignal } from './types.js'

const userAgent =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
const execFileAsync = promisify(execFile)

function ensureHttps(url: string): string {
  if (url.startsWith('//')) {
    return `https:${url}`
  }
  return url
}

function decodeDuckDuckGoUrl(rawUrl: string): string {
  try {
    const decoded = ensureHttps(rawUrl)
    const url = new URL(decoded)
    const direct = url.searchParams.get('uddg')
    return direct ? decodeURIComponent(direct) : decoded
  } catch {
    return rawUrl
  }
}

function buildSignalId(prefix: string, query: string, index: number) {
  return `${prefix}-${query.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${index}`
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\s*Ad\s*/gi, ' ').trim()
}

async function fetchHtml(url: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': userAgent,
      },
    })

    if (response.ok) {
      return response.text()
    }
  } catch {
    // Fall through to PowerShell on Windows.
  }

  if (process.platform !== 'win32') {
    return ''
  }

  try {
    const command = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $resp = Invoke-WebRequest -UseBasicParsing -Uri '${url}' -Headers @{'User-Agent'='${userAgent}'}; $resp.Content`
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', command], {
      maxBuffer: 1024 * 1024 * 4,
    })
    return stdout
  } catch {
    return ''
  }
}

function parseDuckDuckGoResults(html: string, query: string): CandidateSignal[] {
  const $ = cheerio.load(html)
  const results: CandidateSignal[] = []

  $('.result').each((index, element) => {
    if (results.length >= 5) {
      return false
    }

    const title = cleanText($(element).find('.result__a').first().text())
    const snippet = cleanText($(element).find('.result__snippet').first().text())
    const link = $(element).find('.result__a').first().attr('href')?.trim()

    const decodedUrl = decodeDuckDuckGoUrl(link ?? '')

    if (
      !title ||
      !link ||
      /duckduckgo\.com\/y\.js|ad_domain=|ad_provider=/i.test(link) ||
      /duckduckgo\.com\/y\.js|ad_domain=|ad_provider=/i.test(decodedUrl) ||
      title.toLowerCase().includes('viewing ads is privacy protected')
    ) {
      return
    }

    results.push({
      id: buildSignalId('web', query, index),
      title,
      summary: snippet || `${title} 的搜索结果已命中关键词 ${query}`,
      sourceType: 'web',
      sourceName: 'DuckDuckGo HTML',
      sourceUrl: decodedUrl,
      query,
      publishedAt: new Date().toISOString(),
      metrics: {
        likes: 0,
        replies: 0,
        shares: 0,
        views: 0,
      },
    })
  })

  return results
}

export async function collectFromWebSearch(query: string): Promise<CandidateSignal[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const html = await fetchHtml(url)
  return html ? parseDuckDuckGoResults(html, query) : []
}

interface TwitterApiTweet {
  id: string
  url: string
  text: string
  likeCount?: number
  replyCount?: number
  retweetCount?: number
  quoteCount?: number
  viewCount?: number
  createdAt?: string
  author?: {
    userName?: string
    name?: string
  }
}

interface TwitterAdvancedSearchResponse {
  tweets?: TwitterApiTweet[]
}

export async function collectFromTwitter(query: string): Promise<CandidateSignal[]> {
  const apiKey = process.env.TWITTERAPI_IO_API_KEY
  if (!apiKey) {
    return []
  }

  const requestUrl = new URL('https://api.twitterapi.io/twitter/tweet/advanced_search')
  requestUrl.searchParams.set('query', `"${query}" lang:en -is:retweet`)
  requestUrl.searchParams.set('queryType', 'Latest')

  try {
    const response = await fetch(requestUrl, {
      headers: {
        'X-API-Key': apiKey,
        'User-Agent': userAgent,
      },
    })

    if (!response.ok) {
      return []
    }

    const data = (await response.json()) as TwitterAdvancedSearchResponse
    return (data.tweets ?? []).slice(0, 6).map((tweet, index) => ({
      id: tweet.id || buildSignalId('twitter', query, index),
      title: tweet.text.slice(0, 88),
      summary: tweet.text,
      sourceType: 'twitter',
      sourceName: tweet.author?.userName ? `X @${tweet.author.userName}` : 'twitterapi.io',
      sourceUrl: tweet.url,
      query,
      publishedAt: tweet.createdAt ? new Date(tweet.createdAt).toISOString() : new Date().toISOString(),
      metrics: {
        likes: tweet.likeCount ?? 0,
        replies: tweet.replyCount ?? 0,
        shares: (tweet.retweetCount ?? 0) + (tweet.quoteCount ?? 0),
        views: tweet.viewCount ?? 0,
      },
    }))
  } catch {
    return []
  }
}

export async function collectSignals(keywords: string[]): Promise<CandidateSignal[]> {
  const settled = await Promise.all(
    keywords.flatMap((query) => [collectFromWebSearch(query), collectFromTwitter(query)]),
  )

  return settled.flat()
}
