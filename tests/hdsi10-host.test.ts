import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { registerTables } from '../upstream/hds-interlude/src/database'
import { mapMobileConfig, normalizeMobileConfig } from '../runtime/mobile-config'
import { effectiveContextEntryLimit, resolveContextEntryAutoConfig } from '../upstream/hds-interlude/src/context-density'
import type { HostConfig } from '../runtime/host'

const require = createRequire(import.meta.url)
const { startHost } = require('../runtime/generated/host.cjs') as typeof import('../runtime/host')
const { Context } = require('koishi')
const { SQLiteDriver } = require('@minatojs/driver-sqlite')
const listen = async (server: Server) => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as { port: number }).port
}
const close = (server: Server) => new Promise<void>(resolve => server.close(() => resolve()))
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => Promise<boolean>) {
  const deadline = Date.now() + 15000
  do { if (await check()) return; await delay(50) } while (Date.now() < deadline)
  assert.fail('synthetic host condition timed out')
}

async function hostConfig(directory: string, modelPort: number): Promise<HostConfig> {
  const socket = createServer(), port = await listen(socket)
  await close(socket)
  return {
    card: { name: '测试角色', description: '合成角色', personality: '', format: 'v2', warnings: [], raw: {} },
    model: 'fixture', endpoint: `http://127.0.0.1:${modelPort}/fixture`, userName: '测试用户', userProfile: '',
    autoAdvance: false, token: 'hdsi10-synthetic-fixture-token-000001', dataDir: directory, port,
    mobileConfig: { sections: { memory: { enabled: false }, runtime: { userMessageDebounceSeconds: 0 }, schedulePreplan: { enabled: false }, alterSystem: { enabled: false } } },
  }
}

test('1.0.1 local SQLite resumes committed bubbles after restart and pause, but not after interruption', { timeout: 50000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'hdsi10-bubbles-'))
  let callCount = 0
  const model = createServer(async (request, response) => {
    for await (const _ of request) { }
    const replies = [['第一条消息。', '重新启动后才收到的第二条。'], ['第三条消息。', '这条不能投递。'], ['打断后的新回复。'], ['暂停前的回复。', '恢复后才收到的尾泡。']]
    const bubbles = replies[callCount++] ?? ['额外的回复。']
    const content = JSON.stringify({ script: `她给对方发出消息：${bubbles.map(text => `“${text}”`).join('、')}`, interaction: { seen: true, reply: { mode: 'immediate', content: bubbles.join('<sep/>'), bubbleDelaySeconds: bubbles.map((_, index) => index === 0 ? 0 : 6) } } })
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }))
  })
  let host: Awaited<ReturnType<typeof startHost>> | undefined
  try {
    const config = await hostConfig(directory, await listen(model))
    host = await startHost(config)
    assert.equal((await host.dispatch('health', {})).hds, '1.0.1')
    const visible = async () => (await host!.dispatch('messages.history', {}) as { direction: string; content: string; id: string; occurredAt: string }[]).filter(row => row.direction === 'character')
    const first = { requestId: 'hdsi10-ordered-first', content: '合成消息一' }
    await host.dispatch('messages.sendLocal', first)
    await host.dispatch('messages.sendLocal', first)
    await until(async () => (await visible()).length === 1)
    await host.stop()
    host = await startHost(config)
    await until(async () => (await visible()).length === 2)
    const second = { requestId: 'hdsi10-ordered-second', content: '合成消息二' }
    await host.dispatch('messages.sendLocal', second)
    await until(async () => (await visible()).length === 3)
    await host.dispatch('messages.sendLocal', { requestId: 'hdsi10-ordered-interrupt', content: '合成消息三' })
    await until(async () => (await visible()).length === 4)
    const intents = await host.app.database.get('interlude_intent', { type: 'split-message' })
    assert.ok(intents.some(intent => intent.status === 'cancelled' && intent.payload?.privateBubblePlan?.nextIndex === 1))
    const beforePause = await visible()
    await host.dispatch('messages.sendLocal', { requestId: 'hdsi10-ordered-paused', content: '合成消息四' })
    await until(async () => (await visible()).length === 5)
    await host.dispatch('story.pause', {})
    await delay(6200)
    assert.equal((await visible()).length, 5)
    await host.dispatch('story.resume', {})
    await until(async () => (await visible()).length === 6)
    const rows = await visible()
    assert.deepEqual(rows.map(row => row.content), ['第一条消息。', '重新启动后才收到的第二条。', '第三条消息。', '打断后的新回复。', '暂停前的回复。', '恢复后才收到的尾泡。'])
    assert.equal(new Set(rows.map(row => row.id)).size, 6)
    const catchUp = await host.dispatch('messages.since', { since: beforePause.at(-1)!.occurredAt }) as { id: string }[]
    assert.deepEqual(catchUp.map(row => row.id), rows.slice(-2).map(row => row.id))
    assert.ok(rows.every((row, index) => index === 0 || row.occurredAt > rows[index - 1].occurredAt))
    assert.equal(callCount, 4)
  } finally {
    await host?.stop(); await close(model); rmSync(directory, { recursive: true, force: true })
  }
})

test('mobile stable settings preserve defaults and bound opt-in context and contact policy', () => {
  assert.equal(mapMobileConfig(undefined, false).runtime.contextEntryMode, 'fixed')
  const mapped = mapMobileConfig({ sections: { runtime: { contextEntryMode: 'auto' }, deliveryPolicy: { proactivePerTargetDailyCap: 8, minimumRunIntervalMinutes: 30 } } }, true)
  assert.equal(mapped.runtime.contextEntryMode, 'auto')
  assert.deepEqual(mapped.deliveryPolicy, { proactivePerTargetDailyCap: 8, minimumRunIntervalMinutes: 30 })
  const config = resolveContextEntryAutoConfig({ ...mapped.runtime.contextEntry, mode: mapped.runtime.contextEntryMode })
  for (const scope of ['private', 'group'] as const) for (const phase of ['user-message', 'advance']) for (const tier of ['burst', 'high', 'normal', 'low'] as const) {
    assert.ok(effectiveContextEntryLimit({ config, scope, phase, tier, anchor: mapped.runtime.contextEntryLimit }) <= 20)
  }
  for (const invalid of [-1, 1.5, 201, '5']) {
    assert.throws(() => normalizeMobileConfig({ sections: { deliveryPolicy: { proactivePerTargetDailyCap: invalid } } }))
  }
})

test('legacy nullable fields, persona, facts, memory and receipt survive two 1.0.1 starts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'hdsi10-legacy-'))
  const path = join(directory, 'hds.sqlite')
  const old = new Context(), schema = new Context()
  registerTables(schema, true)
  old.plugin(SQLiteDriver, { path })
  const tables = ['interlude_story', 'interlude_participant', 'interlude_script_entry', 'interlude_fact', 'interlude_memory']
  for (const name of tables) {
    const definition = schema.model.tables[name]
    const fields = { ...definition.fields }
    delete fields.sourceChannel
    delete fields.knowledge
    old.model.extend(name, fields, { primary: definition.primary, autoInc: definition.autoInc })
  }
  old.model.extend('mobile_message', { id: 'string(64)', direction: 'string(16)', content: 'text', occurredAt: 'timestamp', status: 'string(32)', images: 'json', audio: 'json' }, { primary: 'id' })
  const storyId = 'character:mobile-local:local-role', participantId = 'mobile-local:local-role:local-user'
  const when = new Date('2026-10-02T13:30:00Z')
  let host: Awaited<ReturnType<typeof startHost>> | undefined
  try {
    await old.start()
    const local = { platform: 'mobile-local', selfId: 'local-role', userId: 'local-user', channelId: 'private:local-user', status: 'active', createdAt: when, updatedAt: when }
    await old.database.create('interlude_story', { ...local, id: storyId, cursorAt: when, setting: { character: { name: '旧角色', profile: '旧角色设定' }, user: { name: '旧用户', profile: '' }, timezone: 'Asia/Shanghai' }, state: {} })
    await old.database.create('interlude_participant', { ...local, id: participantId, storyId, displayName: '旧用户', relationship: '邻居', state: {} })
    await old.database.create('interlude_script_entry', { id: 31, storyId, participantId, actor: 'character', kind: 'character-message', content: '旧历史', metadata: {}, occurredAt: when, createdAt: when })
    await old.database.create('interlude_fact', { id: 18, storyId, participantId, scope: 'world', content: '旧事实', status: 'active', sourceEntryIds: [31], createdAt: when, updatedAt: when })
    await old.database.create('interlude_memory', { id: 12, storyId, participantId, category: 'event', content: '旧记忆', status: 'active', sourceEntryId: 31, createdAt: when, updatedAt: when })
    await old.database.create('mobile_message', { id: 'legacy-visible', direction: 'character', content: '旧历史', occurredAt: when, status: 'delivered' })
    await old.stop()
    const config = await hostConfig(directory, 1)
    const oldSettings = { sections: { urge: { enabled: true, frequency: 'low', proactiveWillingnessThreshold: .6 } } }
    assert.deepEqual(normalizeMobileConfig(oldSettings), { sections: { urge: { enabled: true, frequency: 'low' } }, backgroundLimit: 120 })
    const preserved = readFileSync(path)
    await assert.rejects(startHost({ ...config, mobileConfig: { sections: { urge: { frequency: 'invalid' } } } }))
    assert.deepEqual(readFileSync(path), preserved, 'invalid settings must not mutate the old database')
    for (const _ of [1, 2]) {
      host = await startHost({ ...config, mobileConfig: oldSettings })
      const snapshot = await host.dispatch('story.snapshot', {}) as any
      assert.equal(snapshot.story.id, storyId)
      assert.equal(snapshot.story.setting.character.name, '旧角色')
      assert.equal(snapshot.entries.filter((entry: any) => entry.id === 31 && entry.content === '旧历史').length, 1)
      assert.equal(snapshot.facts.find((row: any) => row.id === 18)?.content, '旧事实')
      assert.equal(snapshot.memories.find((row: any) => row.id === 12)?.content, '旧记忆')
      assert.equal((await host.dispatch('messages.history', {}) as any[]).filter(row => row.id === 'legacy-visible' && row.content === '旧历史').length, 1)
      await host.stop(); host = undefined
    }
  } finally { await old.stop(); await host?.stop(); rmSync(directory, { recursive: true, force: true }) }
})
