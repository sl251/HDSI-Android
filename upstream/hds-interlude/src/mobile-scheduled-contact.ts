import { Time } from 'koishi'
import { clip, inferredFollowUpCommitment, interactionPromisesFollowUp, normalizeFollowUpCommitment, toDate } from './narrative-normalizers'
import { calendarDayKey } from './time'
import type { RuntimeConfig } from './service'
import type { FollowUpCommitmentDraft, NarrativeDecision } from './types'

export function scheduledNumber(value: string): number {
  if (value === '半') return 0.5
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value)
  const digits = '零一二三四五六七八九'
  let total = 0, digit = 0
  for (const char of value.replaceAll('〇', '零').replaceAll('两', '二')) {
    const unit = ({ 十: 10, 百: 100, 千: 1000 } as Record<string, number>)[char]
    if (unit) { total += (digit || 1) * unit; digit = 0 }
    else if (digits.includes(char)) digit = digits.indexOf(char)
    else return NaN
  }
  return total + digit
}
export function scheduledContactTime(text: string, now: Date, timezone: string): { detected: boolean; dueAt?: string; reasonCode?: string } {
  const number = String.raw`(?:\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千]+|半)`
  const times: number[] = []
  let detected = false
  for (const match of text.matchAll(new RegExp(String.raw`(${number})\s*(秒钟?|分钟|小时|seconds?|minutes?|hours?)\s*(?:之?后|later)?`, 'giu'))) {
    detected = true
    const amount = scheduledNumber(match[1])
    const unit = /^(?:秒|second)/i.test(match[2]) ? 1000 : /^(?:分|minute)/i.test(match[2]) ? 60000 : 3600000
    times.push(now.getTime() + amount * unit)
  }
  for (const match of text.matchAll(new RegExp(String.raw`(今天|今晚|明天)?\s*(${number})(?:[:：](\d{2})|点(?:(${number})分?|(半))?)`, 'gu'))) {
    detected = true
    let hour = scheduledNumber(match[2]); const minute = match[5] ? 30 : match[3] ? Number(match[3]) : match[4] ? scheduledNumber(match[4]) : 0
    if (match[1] === '今晚' && hour < 12) hour += 12
    if (!Number.isInteger(hour) || hour > 23 || !Number.isInteger(minute) || minute > 59) return { detected, reasonCode: 'ambiguous-time' }
    const day = calendarDayKey(now, timezone)
    const target = new Date(day + 'T00:00:00Z'); if (match[1] === '明天') target.setUTCDate(target.getUTCDate() + 1)
    target.setUTCHours(hour, minute)
    const targetMillis = target.getTime()
    let utc = targetMillis
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    for (let i = 0; i < 3; i++) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(utc)).map(part => [part.type, part.value]))
      const represented = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
      utc += targetMillis - represented
    }
    times.push(utc)
  }
  if (!detected) return { detected: /稍后|晚点|一会|later|\d|[零一二两三四五六七八九十]+点/i.test(text), reasonCode: 'ambiguous-time' }
  const unique = [...new Set(times)]
  if (unique.length !== 1 || !Number.isFinite(unique[0])) return { detected, reasonCode: 'ambiguous-time' }
  if (unique[0] <= now.getTime() || /分钟前|小时前|秒前/.test(text)) return { detected, reasonCode: 'past-time' }
  return { detected, dueAt: new Date(unique[0]).toISOString() }
}
export function isScheduledContactRequest(content: string): boolean {
  const text = content.replace(/“[^”]*”|"[^"]*"|「[^」]*」|‘[^’]*’|'[^']*'/g, '')
  if (/如果|假如|不要|不用|不必|别(?:再|给我|联系|提醒)|\b(?:if|never|don.t)\b/i.test(text)) return false
  return /(?:给我|向我).{0,12}(?:消息|信息)|发.{0,8}消息给我|联系我|提醒(?!你|他|她)|\b(?:message|text|contact|remind) me\b/i.test(text)
}
export function classifyFollowUp(content: unknown, now: Date, timezone: string, userMessage = '', minimumSeconds = 300): FollowUpCommitmentDraft | undefined {
  if (typeof content !== 'string') return
  for (const sentence of content.replace(/^I’ll/i, 'I will').split(/[。！!;；\n]/)) {
    const text = sentence.trim()
    if (/[?？“”"「」‘’]|如果|假如|不会|不能|不想|不打算|他说|她说|我不|不再|不(?:主动)?(?:给你|向你|联系你|提醒你)|\b(?:if|not|never)\b|won.t|cannot|can.t/i.test(text)) continue
    const chinese = /^(?:好[的啊]?[,，、 ]*)?我(?:会|到时会|答应)?\s*(?:在|再过|过)?[\d零〇一二两三四五六七八九十百千半今明再]/u.test(text) && /(?:给你|向你)(?:发(?:一条)?消息|发信息|发送消息)|联系你|提醒你/u.test(text)
    const english = /^(?:OK[,， ]*)?I(?:'ll|’ll| will)\b.*\b(?:message|text|contact|remind) you\b.*\bin\s+\d+(?:\.\d+)?\s+(?:seconds?|minutes?|hours?)/i.test(text)
    if (chinese || english) {
      if (userMessage && !isScheduledContactRequest(userMessage)) return
      const parsed = scheduledContactTime(text, now, timezone)
      const requested = userMessage ? scheduledContactTime(userMessage, now, timezone) : undefined
      if (!parsed.dueAt || (requested?.detected && (!requested.dueAt || requested.dueAt !== parsed.dueAt))) return
      return normalizeFollowUpCommitment({ kind: 'scheduled-contact', summary: clip('定时联系：' + text, 360), notBefore: parsed.dueAt }, now, minimumSeconds)
    }
  }
  if (interactionPromisesFollowUp(content)) return inferredFollowUpCommitment(content, now, minimumSeconds)
}
/** Validate the plan before any non-streaming confirmation can leave the host. */
export function scheduledContactIssue(decision: NarrativeDecision, userMessage: string, now: Date, timezone: string, runtime: RuntimeConfig): string | undefined {
  const reply = decision.interaction?.reply
  const scheduled = decision.followUpCommitment?.kind === 'scheduled-contact' || reply?.purpose === 'scheduled-contact'
  const accepted = typeof reply?.content === 'string' && /^(?:好[的啊呀]?[,，、 ]*)?(?:我(?:会|在|过|再|明天|今天|今晚|[零一二两三四五六七八九十\d])|I(?:'ll|’ll| will)).*(?:给你.*(?:消息|信息)|联系你|提醒你|message you|text you|contact you|remind you)/i.test(reply.content) && !/不会|不能|不想|不再|不(?:主动)?(?:给你|向你|联系你|提醒你)|如果|假如|\b(?:not|never)\b|won.t|can.t|[?？“”"「」]/i.test(reply.content)
  if (!scheduled && !accepted) return
  if (!isScheduledContactRequest(userMessage)) return scheduled ? 'not-contact-request' : undefined
  const requested = scheduledContactTime(userMessage, now, timezone)
  if (!requested.dueAt) return 'ambiguous-time'
  const delay = new Date(requested.dueAt).getTime() - now.getTime()
  if (reply?.mode === 'delayed' && reply.purpose === 'scheduled-contact') {
    if (decision.followUpCommitment || decision.intents?.length) return 'duplicate-plan'
    if (delay < runtime.minimumDelayedReplySeconds * 1000 || delay > runtime.maximumDelayedReplyMinutes * Time.minute || toDate(reply.sendAt)?.getTime() !== new Date(requested.dueAt).getTime() || !reply.content?.trim()) return 'invalid-plan-time'
    return
  }
  const draft = decision.followUpCommitment ?? classifyFollowUp(reply?.content, now, timezone, userMessage, runtime.minimumFollowUpCommitmentSeconds ?? 300)
  if (reply?.mode !== 'immediate' || !reply.content || !decision.script?.includes(reply.content) || !draft || draft.kind !== 'scheduled-contact' || toDate(draft.notBefore)?.getTime() !== new Date(requested.dueAt).getTime() || !normalizeFollowUpCommitment(draft, now, runtime.minimumFollowUpCommitmentSeconds)) return 'invalid-plan-time'
  if (decision.intents?.length) return 'duplicate-plan'
}
