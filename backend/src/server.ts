import Fastify from 'fastify'
import cors from '@fastify/cors'
import dotenv from 'dotenv'

import { collectSignals } from './collectors.js'
import { getMonitorConfig } from './config.js'
import { sendAlertEmail, sendTestEmail } from './notifier.js'
import { buildDashboardFromSignals } from './pipeline.js'
import type { DashboardPayload } from './types.js'

dotenv.config()

const app = Fastify({ logger: true })
const port = Number(process.env.PORT ?? 8787)
const config = getMonitorConfig()

let dashboardCache: DashboardPayload | null = null
const clients = new Set<import('node:http').ServerResponse>()

async function buildDashboardPayload(): Promise<DashboardPayload> {
  const signals = await collectSignals(config.keywords)
  return buildDashboardFromSignals(signals, config.keywords)
}

function broadcast(event: string, payload: unknown) {
  const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
  for (const client of clients) {
    client.write(message)
  }
}

async function refreshDashboard() {
  dashboardCache = await buildDashboardPayload()
  broadcast('dashboard', dashboardCache)
  await sendAlertEmail(dashboardCache.alerts, dashboardCache)

  return {
    ok: true,
    refreshedAt: dashboardCache.refreshedAt,
  }
}

app.register(cors, {
  origin: true,
})

app.get('/api/health', async () => ({
  ok: true,
  service: 'jenkiin-hot-monitor-backend',
  timestamp: new Date().toISOString(),
}))

app.get('/api/dashboard', async () => {
  dashboardCache ??= await buildDashboardPayload()
  return dashboardCache
})

app.get('/api/refresh', refreshDashboard)
app.post('/api/refresh', refreshDashboard)

app.get('/api/notify/test', async () => {
  await sendTestEmail()
  return { ok: true }
})

app.get('/api/stream', async (request, reply) => {
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })

  const client = reply.raw
  clients.add(client)

  if (!dashboardCache) {
    dashboardCache = await buildDashboardPayload()
  }

  client.write(`event: dashboard\ndata: ${JSON.stringify(dashboardCache)}\n\n`)
  const heartbeat = setInterval(() => {
    client.write('event: heartbeat\ndata: {"ok":true}\n\n')
  }, 15000)

  request.raw.on('close', () => {
    clearInterval(heartbeat)
    clients.delete(client)
  })

  return reply.hijack()
})

const start = async () => {
  try {
    await app.listen({ port, host: '0.0.0.0' })
    dashboardCache = await buildDashboardPayload()

    const interval = Math.max(config.refreshIntervalMinutes, 3) * 60 * 1000
    setInterval(async () => {
      try {
        dashboardCache = await buildDashboardPayload()
        broadcast('dashboard', dashboardCache)
        await sendAlertEmail(dashboardCache.alerts, dashboardCache)
      } catch (error) {
        app.log.error(error)
      }
    }, interval)
  } catch (error) {
    app.log.error(error)
    process.exit(1)
  }
}

start()
