export function withMessageDiagnostics(source, kind) {
  source = source.replace(/\r\n/g, '\n')
  const edit = (before, after) => {
    if (source.split(after).length === 2) return
    if (source.split(before).length !== 2) throw new Error(`Message diagnostics overlay anchor drift (${kind}): ${before.slice(0, 100)}`)
    source = source.replace(before, () => after)
  }
  let imports
  if (kind === 'service') {
    imports = "import { diagnosticError, diagnosticEvent, diagnosticModelAttempts, runMessageDiagnostics, withDeliveryDiagnostics } from '../../../runtime/message-diagnostics'\n"
    edit('    const task = executePrivateNarrativeTurn(this, key, revision)', `    const ids = (this.turnEngine.getTurn(key)?.messages ?? []).flatMap(message => message.messageId ? [message.messageId] : [])
    const task = runMessageDiagnostics((this.config.model as any).mobileDiagnostics, ids, () => executePrivateNarrativeTurn(this, key, revision))`)
    edit('    return { messages: prepared, commit, scriptEntry }', "    diagnosticEvent('commit', 'succeeded', { entryId: scriptEntry?.id })\n    return { messages: prepared, commit, scriptEntry }")
    edit('    const startedAt = Date.now()\n    const usingNarrativeModel', '    const modelAttemptsBefore = diagnosticModelAttempts()\n    const startedAt = Date.now()\n    const usingNarrativeModel')
    edit('      this.health?.recordNarrativeFailed(story.id)', "      if (diagnosticModelAttempts() === modelAttemptsBefore) diagnosticEvent('model', 'failed', { reason: diagnosticError(error) })\n      this.health?.recordNarrativeFailed(story.id)")
    edit('    if (dueBatch) {\n      const current = await this.getStory(story.id)', `    if (dueBatch) await withDeliveryDiagnostics((this.config.model as any).mobileDiagnostics,
      dueBatch.flatMap(intent => typeof intent.payload?.scriptEvent?.scriptEntryId === 'number' ? [intent.payload.scriptEvent.scriptEntryId] : []), async () => {
      const current = await this.getStory(story.id)`)
    edit('    }\n    if (dueBatches.length > 1) {', '    })\n    if (dueBatches.length > 1) {')
    edit("          const streamRecovery = dueBatch.every(intent => intent.type === 'narrative-retry' && intent.payload?.streamRecovery === true)", `          diagnosticEvent('decision', succeeded ? decision.interaction?.reply?.mode ?? 'unknown' : 'failed')
          const streamRecovery = dueBatch.every(intent => intent.type === 'narrative-retry' && intent.payload?.streamRecovery === true)`)
  }
  if (kind === 'turn-executor') {
    imports = "import { diagnosticEvent, diagnosticError } from '../../../../runtime/message-diagnostics'\n"
    edit('      emit(\'generating\')', "      emit('generating')\n      diagnosticEvent('processing', 'started', { count: batch.length })")
    edit('        : narrative.decision\n      const sticker = svc.resolveSticker(decision.localMedia, stickerCatalog)', "        : narrative.decision\n      const sticker = svc.resolveSticker(decision.localMedia, stickerCatalog)\n      diagnosticEvent('sticker', sticker ? 'selected' : 'skipped', { count: stickerCatalog.length })")
    edit('        const persisted = await svc.persistDecision(current, currentParticipant, {', `        diagnosticEvent('decision', succeeded ? (sticker ? 'sticker_reply' : decision.interaction?.reply?.mode ?? 'unknown') : 'failed', {
          reason: succeeded && !sticker && !decision.interaction?.reply?.mode ? 'unavailable_structure' : undefined,
          willingness: decision.voice?.willingness,
        })
        const persisted = await svc.persistDecision(current, currentParticipant, {`)
    edit('          await svc.scheduleNarrativeRetry(current.id, currentParticipant.id, now)', "          diagnosticEvent('processing', 'retry')\n          await svc.scheduleNarrativeRetry(current.id, currentParticipant.id, now)")
    edit("        svc.reportStandalone('warn', '合并写作任务失败：参与者=%s 错误=%s', turn.participantId, error)", "        diagnosticEvent('processing', 'failed', { reason: diagnosticError(error) })\n        svc.reportStandalone('warn', '合并写作任务失败：参与者=%s 错误=%s', turn.participantId, error)")
    edit('      if (batch.length) emit(outcome)', "      diagnosticEvent('processing', turn.obsoleteRequestIds.has(requestId) ? 'requeued' : 'settled')\n      if (batch.length) emit(outcome)")
  }
  if (kind === 'narrator') {
    imports = "import { diagnosticCall } from '../../../runtime/message-diagnostics'\n"
    const signature = "(provider: ProviderConfig, request: NarrativeRequest, overrides: ChatRequestOverrides = {}, usages: TokenUsageRecord[] = [], task = '主叙事'): Promise<NarrativeDecision> {"
    edit(`  private async requestProvider${signature}`, `  private async requestProvider${signature}
    return diagnosticCall('model', () => this.mobileRequestProvider(provider, request, overrides, usages, task), { attempt: overrides.attemptIndex, providerSlot: Math.max(0, this.config.providers.findIndex(row => row.id === provider.id) + 1) })
  }
  private async mobileRequestProvider${signature}`)
  }
  return imports && !source.startsWith(imports) ? imports + source : source
}
