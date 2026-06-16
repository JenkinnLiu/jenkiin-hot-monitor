import nodemailer from 'nodemailer'

import type { AlertItem, DashboardPayload } from './types.js'

const sentAlertIds = new Set<string>()

function canSendEmail() {
  return (
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    process.env.SMTP_FROM &&
    process.env.SMTP_TO
  )
}

export async function sendAlertEmail(alerts: AlertItem[], payload: DashboardPayload): Promise<void> {
  if (!canSendEmail()) {
    return
  }

  const unsentAlerts = alerts.filter((alert) => !sentAlertIds.has(alert.id))
  if (unsentAlerts.length === 0) {
    return
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  })

  const recipients = process.env.SMTP_TO!.split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  const html = `
    <h2>Jenkiin Hot Monitor 告警</h2>
    <p>刷新时间：${payload.refreshedAt}</p>
    <ul>
      ${unsentAlerts
        .map(
          (alert) =>
            `<li><strong>${alert.title}</strong> | 规则：${alert.rule} | 级别：${alert.level} | 时间：${alert.triggeredAt}</li>`,
        )
        .join('')}
    </ul>
    <p>AI 摘要：${payload.aiBriefing.summary}</p>
  `

  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to: recipients,
    subject: `Jenkiin 热点告警 ${unsentAlerts.length} 条`,
    html,
  })

  unsentAlerts.forEach((alert) => sentAlertIds.add(alert.id))
}

export async function sendTestEmail(): Promise<void> {
  if (!canSendEmail()) {
    throw new Error('SMTP 未配置完整')
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  })

  const recipients = process.env.SMTP_TO!.split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to: recipients,
    subject: 'Jenkiin Hot Monitor 测试邮件',
    html: '<p>测试邮件发送成功，SMTP 已联通。</p>',
  })
}
