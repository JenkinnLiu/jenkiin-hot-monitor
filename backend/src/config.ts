const defaultKeywords = ['AI Agent', 'OpenRouter', 'Browser Notification', 'Indie Hacker']

export interface MonitorConfig {
  keywords: string[]
  refreshIntervalMinutes: number
  twitterEnabled: boolean
  smtpEnabled: boolean
  smtpRecipients: string[]
}

export function getMonitorConfig(): MonitorConfig {
  const keywords =
    process.env.MONITOR_KEYWORDS?.split(',')
      .map((item) => item.trim())
      .filter(Boolean) ?? defaultKeywords

  const refreshIntervalMinutes = Number(process.env.REFRESH_INTERVAL_MINUTES ?? 15)
  const smtpRecipients =
    process.env.SMTP_TO?.split(',')
      .map((item) => item.trim())
      .filter(Boolean) ?? []

  return {
    keywords,
    refreshIntervalMinutes: Number.isFinite(refreshIntervalMinutes) ? refreshIntervalMinutes : 15,
    twitterEnabled: Boolean(process.env.TWITTERAPI_IO_API_KEY),
    smtpEnabled:
      Boolean(process.env.SMTP_HOST) &&
      Boolean(process.env.SMTP_USER) &&
      Boolean(process.env.SMTP_PASS) &&
      Boolean(process.env.SMTP_FROM) &&
      smtpRecipients.length > 0,
    smtpRecipients,
  }
}
