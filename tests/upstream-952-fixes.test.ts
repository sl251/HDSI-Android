import assert from 'node:assert/strict'
import test from 'node:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { Config } from '../upstream/hds-interlude/src/index'
import { InterludeService } from '../upstream/hds-interlude/src/service'
import { emptyStorySetting, emptyStoryState, type NarrativeDecision, type NarrativeIntent, type WebObservation } from '../upstream/hds-interlude/src/types'

const now = new Date('2026-10-19T08:29:11.000Z')
const future = new Date(now.getTime() + 3 * 60 * 60 * 1000)

function proactiveCheckIntent(participantId: string, id: number): NarrativeIntent {
  return { id, storyId: 's', participantId, type: 'proactive-check', summary: 'recheck whether to reach out',
    notBefore: now, status: 'pending', payload: {}, createdAt: now, updatedAt: now } as NarrativeIntent
}

interface PersistResult {
  messages: Array<{ participantId: string, content: string, userInitiated?: boolean, scriptEvent?: { eventId: string } }>
  entries: any[]
  intents: any[]
  reports: string[]
  rechecks: unknown[]
  host: any
}

async function persist(decision: NarrativeDecision, options: {
  phase?: 'intent-due' | 'advance'
  history?: Array<{ participantId: string; minutesAgo: number; userInitiated?: boolean }>
  policy?: { proactivePerTargetDailyCap?: number; minimumRunIntervalMinutes?: number }
  allowProactive?: boolean
} = {}): Promise<PersistResult> {
  const participantId = 'alice'
  const story: any = { id: 's', setting: emptyStorySetting(), state: emptyStoryState(), cursorAt: now }
  const history = { kind: 'script', metadata: { deliveryActions: options.history?.map((row, index) => ({
    commitId: 'old', eventId: `old-${index}`, status: 'delivered', participantId: row.participantId,
    updatedAt: new Date(now.getTime() - row.minutesAgo * 60000).toISOString(), userInitiated: row.userInitiated,
  })) ?? [] } }
  const entries: any[] = []
  const intents: any[] = []
  const reports: string[] = []
  const rechecks: unknown[] = []
  let intentSeq = 100
  const participants = [
    { id: participantId, state: {}, updatedAt: now },
    { id: 'bob', state: {}, updatedAt: now },
  ]
  const queryIntents = (query: any, opts?: any) => {
    let rows = intents.slice()
    if (query?.status) rows = rows.filter((intent: any) => intent.status === query.status)
    if (query?.participantId?.$in) rows = rows.filter((intent: any) => query.participantId.$in.includes(intent.participantId))
    if (query?.id?.$gt) rows = rows.filter((intent: any) => intent.id > query.id.$gt)
    if (opts?.sort?.id === 'desc') rows = rows.sort((left: any, right: any) => right.id - left.id)
    return rows.slice(0, opts?.limit ?? rows.length)
  }
  const host: any = Object.assign(Object.create(InterludeService.prototype), {
    queues: new Map(), serialScope: new AsyncLocalStorage<string>(), serialWatchdog: new Map(),
    config: {
      runtime: { ...Config.dict.runtime({}), allowProactiveMessages: options.allowProactive !== false },
      sharedStory: { maxCrossConversationActions: 8 },
      onebot: { groupChats: [] },
      urge: { enabled: false },
      agency: { enabled: false },
      deliveryPolicy: options.policy,
    },
    participants: async () => participants,
    canHandleParticipant: (participant: any) => participant.id !== 'carol',
    shouldRefreshContinuity: () => false,
    activeScene: async () => null,
    pruneWorkingDetails: (value: any) => value ?? [],
    appendEntry: async (_storyId: string, draft: any) => {
      const entry = { ...draft, id: entries.length + 1, storyId: 's', createdAt: now }
      entries.push(entry)
      return entry
    },
    applyIntentUpdates: async () => 0,
    updateAlterSystem: () => undefined,
    appendMemory: async () => {},
    appendIntent: async (_id: string, draft: any) => {
      const notBefore = new Date(draft.notBefore)
      if (!notBefore || notBefore <= now) return
      intents.push({ ...draft, id: ++intentSeq, storyId: 's', status: 'pending', createdAt: now, updatedAt: now })
    },
    appendProactiveCheck: async (_story: unknown, candidate: unknown, _at: unknown, reason: unknown) => { rechecks.push({ candidate, reason }) },
    scheduleDueIntentWake: () => {},
    deferUnresolvedDueFollowUps: async () => {},
    ensureEndpointRegistry: async () => {},
    dbGet: async (table: string, query: any, opts?: any) => {
      if (table === 'interlude_intent') return queryIntents(query, opts)
      if (table === 'interlude_script_entry') return query?.kind === 'script' ? [history, ...entries.filter(entry => entry.kind === 'script')] : entries.filter(entry => entry.id === query?.id)
      return []
    },
    dbSet: async (table: string, query: any, patch: any) => {
      if (table === 'interlude_intent') Object.assign(intents.find((intent: any) => intent.id === query.id), patch)
      if (table === 'interlude_script_entry') Object.assign(entries.find((entry: any) => entry.id === query.id), patch)
    },
    reportOperation: (...args: any[]) => { reports.push(args.slice(4).map(String).join(' ')) },
    reportCommunicationEvent: () => {},
    reportStandalone: () => {},
    pendingProactiveCount: 0,
    longHorizonSweep: async () => {},
    sendOutgoingMessages: () => assert.fail('Persistence must not send directly'),
  })
  const participant: any = options.phase === 'advance' ? null : participants.find(item => item.id === participantId)
  const phase = options.phase ?? 'intent-due'
  const contextIntents = phase === 'intent-due' ? [proactiveCheckIntent(participantId, 900)] : []
  const result = await host.persistDecision(story, participant, decision, now, now, options.allowProactive !== false, phase, contextIntents)
  return { ...result, entries, intents, reports, rechecks, host } as PersistResult
}

const replyDecision = (extra: Partial<NarrativeDecision> = {}): NarrativeDecision => ({
  script: '她拿起手机，把吃饱了的消息发了出去。',
  interaction: { seen: false, reply: { mode: 'immediate', content: '吃饱了 撑得走不动路' } },
  agencyWindow: { activityLoad: 'free', privacy: 'private', deviceAccess: 'available', validUntil: future.toISOString(), basis: '宿舍独处，手机在手上' },
  intents: [
    { type: 'follow-up', summary: '刚发过吃饱的消息，对方尚未查看', notBefore: future.toISOString(), participantId: 'alice' } as never,
    { type: 'reminder', summary: '提醒 bob 还书', notBefore: future.toISOString(), participantId: 'bob' } as never,
  ],
  ...extra,
} as NarrativeDecision)

test('legacy proactive-check keeps a ready reply on the stable delivery ledger without a synthetic candidate', async () => {
  const result = await persist(replyDecision())
  assert.equal(result.messages.length, 1, '已写好的可见回复必须进入投递管线')
  assert.equal(result.messages[0].content, '吃饱了 撑得走不动路')
  assert.equal(result.messages[0].participantId, 'alice')
  assert.equal(result.messages[0].userInitiated, false)
  assert.equal(result.entries.filter((entry: any) => entry.kind === 'outgoing-delivery-failed').length, 0, '不得出现撤回账目')
  const script = result.entries.find((entry: any) => entry.kind === 'script')
  assert.equal(script.metadata.deliveryActions.find((action: any) => action.eventId === result.messages[0].scriptEvent?.eventId)?.status, 'pending')
  // B 不触发：没有撤回就不该有中和注记
  assert.equal(result.intents.filter((intent: any) => intent.summary.includes('从未发出')).length, 0)
})

test('stable interval policy cancels the action and annotates only the new target intents', async () => {
  const result = await persist(replyDecision(), { policy: { minimumRunIntervalMinutes: 30 }, history: [{ participantId: 'alice', minutesAgo: 10 }] })
  assert.deepEqual(result.messages, [], '风控拦截时仍不得投递')
  const failed = result.entries.filter((entry: any) => entry.kind === 'outgoing-delivery-failed')
  assert.equal(failed.length, 1, '撤回必须留痕')
  assert.equal(failed[0].metadata.reason, 'policy-run-interval')
  assert.equal(result.rechecks.length, 0)
  // B：同参与者的新意图被中和，其他参与者的意图不动
  const poisoned = result.intents.find((intent: any) => intent.participantId === 'alice')
  const untouched = result.intents.find((intent: any) => intent.participantId === 'bob')
  assert.match(poisoned.summary, /从未发出/, '同轮同参与者的意图必须携带未发送注记')
  assert.equal(poisoned.payload.sendWithdrawnTurn, 'policy-run-interval')
  assert.doesNotMatch(untouched.summary, /从未发出/, '无关参与者的意图不得被注记')
  assert.equal(untouched.payload.sendWithdrawnTurn, undefined)
  // 注记幂等
  await result.host.annotateWithdrawnTurnIntents({ id: 's', setting: {} }, 100, new Set(['alice']), 'policy-run-interval', now)
  assert.equal(poisoned.summary.split('从未发出').length - 1, 1, '重复调用不得叠加尾缀')
})

test('the global gate still suppresses a ready legacy proactive reply', async () => {
  const result = await persist(replyDecision(), { allowProactive: false })
  assert.deepEqual(result.messages, [])
})
function makeHost(options: { failCreate?: boolean } = {}) {
  const creations: Array<{ table: string, data: any }> = []
  const intentUpdates: Array<{ id: number, patch: any }> = []
  const appended: any[] = []
  const reports: string[] = []
  let seq = 0
  const host: any = Object.assign(Object.create(InterludeService.prototype), {
    config: { browser: { maxExcerptCharacters: 3000 } },
    dbCreate: async (table: string, data: unknown) => {
      creations.push({ table, data })
      if (options.failCreate) throw new Error('UNIQUE constraint failed: interlude_web_observation.id')
      return { ...(data as object), id: ++seq }
    },
    dbSet: async (_table: string, query: any, patch: any) => { intentUpdates.push({ id: query.id, patch }) },
    appendEntry: async (_storyId: string, draft: any) => { appended.push(draft) },
    reportOperation: (...args: any[]) => { reports.push(args.slice(4).map(String).join(' ')) },
    reportStandalone: () => {},
  })
  return { host, creations, intentUpdates, appended, reports }
}

test('A1: 连续两次落库获得不同自增 id，candidate 不携带主键', async () => {
  const { host, creations, appended } = makeHost()
  const first = await host.saveWebObservation('s', 'alice', null, 'visit', '', 'https://example.com/a', '标题', '正文', '摘要', 'success', now)
  const second = await host.saveWebObservation('s', 'alice', null, 'visit', '', 'https://example.com/b', '标题2', '正文2', '摘要2', 'success', now)
  assert.notEqual(first.id, second.id, '自增主键必须不同——第 2 次不得再撞 UNIQUE')
  assert.equal(creations.length, 2)
  for (const { data } of creations) {
    assert.equal('id' in data, false, '落库 candidate 必须交给 AUTOINCREMENT，不得出现 id 字段')
  }
  assert.equal(appended.length, 2, '每次成功落库都应留下 web-observation 时间线条目')
  assert.equal(appended[0].metadata.observationId, first.id)
})

test('A2: persist=false 返回内存占位对象（id:0），不触库', async () => {
  const { host, creations } = makeHost()
  const observation: WebObservation = await host.saveWebObservation('s', 'alice', 7, 'search', '关键词', '', '', '', '', 'blocked', now, false)
  assert.equal(observation.id, 0)
  assert.equal(observation.status, 'blocked')
  assert.deepEqual(creations, [])
})


test('retired candidate fields do not override a script-bound reply', async () => {
  for (const outcome of ['let-go', 'recheck-later']) {
    const result = await persist(replyDecision({ proactiveContact: { participantId: 'alice', origin: 'life-event', motive: 'neutral contact', disclosure: 'ordinary', outcome, willingness: 1 } as any }))
    assert.equal(result.messages.length, 1)
  }
  assert.equal((await persist(replyDecision({ agencyWindow: undefined }))).messages.length, 1)
})
test('withdrawal annotations select only new pending intents in the same story and participants', async () => {
  const rows = [
    { id: 101, storyId: 's', participantId: 'alice', status: 'pending', summary: 'new', payload: {} },
    { id: 99, storyId: 's', participantId: 'alice', status: 'pending', summary: 'old', payload: {} },
    { id: 102, storyId: 'other', participantId: 'alice', status: 'pending', summary: 'other', payload: {} },
    { id: 103, storyId: 's', participantId: 'bob', status: 'pending', summary: 'bob', payload: {} },
    { id: 104, storyId: 's', participantId: 'alice', status: 'completed', summary: 'done', payload: {} },
  ]
  const host: any = Object.assign(Object.create(InterludeService.prototype), { dbGet: async (_t: string, q: any) => rows.filter(row => row.storyId === q.storyId && row.status === q.status && row.id > q.id.$gt && q.participantId.$in.includes(row.participantId)), dbSet: async (_t: string, q: any, patch: any) => Object.assign(rows.find(row => row.id === q.id)!, patch), reportOperation: () => {} })
  await host.annotateWithdrawnTurnIntents({ id: 's' }, 100, new Set(['alice']), 'mock-gate', now)
  assert.equal(rows.filter(row => row.summary.includes('从未发出')).length, 1); assert.equal(rows[0].status, 'pending')
})

test('advance withdrawal annotates only the target participant new intents and preserves authored script', async () => {
  const script = '她拿起手机，<say id="contact">在吗</say>。'
  const result = await persist(replyDecision({ script, interaction: undefined,
    crossConversationActions: [{ participantId: 'alice', mode: 'immediate', actionId: 'contact', content: '在吗', willingness: 1 }],
  }), { phase: 'advance', policy: { proactivePerTargetDailyCap: 1 }, history: [{ participantId: 'alice', minutesAgo: 30 }] })
  assert.deepEqual(result.messages, [])
  assert.ok(result.entries.some(entry => entry.kind === 'outgoing-delivery-failed'))
  assert.ok(result.intents.find(intent => intent.participantId === 'alice').payload.sendWithdrawnTurn)
  assert.equal(result.intents.find(intent => intent.participantId === 'bob').payload.sendWithdrawnTurn, undefined)
  assert.match(result.entries.find(entry => entry.kind === 'script').content, /她拿起手机/)
})


test('daily cap uses the target ledger without charging a user-initiated reply', async () => {
  const policy = { proactivePerTargetDailyCap: 1 }
  const history = [{ participantId: 'alice', minutesAgo: 10, userInitiated: true }, { participantId: 'bob', minutesAgo: 20 }]
  const capped = await persist(replyDecision(), { policy, history: [...history, { participantId: 'alice', minutesAgo: 30 }] })
  assert.deepEqual(capped.messages, [])
  assert.ok(capped.entries.some(entry => entry.metadata?.reason === 'policy-daily-cap'))
  assert.equal((await persist(replyDecision(), { policy, history })).messages.length, 1)
})
