import { readFile } from 'node:fs/promises'
import { withMessageDiagnostics } from './mobile-diagnostics.mjs'

export function withOneBotVoice(source, kind = 'pipeline') {
  source = source.replace(/\r\n/g, '\n')
  const edit = (before, after) => {
    if (source.split(after).length === 2) return
    if (source.split(before).length !== 2) throw new Error(`OneBot voice overlay unknown/ambiguous anchor (${kind}): ${before.trim().slice(0, 100)}`)
    source = source.replace(before, () => after)
  }
  if (kind === 'pipeline') {
    const imports = "import { normalizeVoiceDecision } from '../../../../runtime/voice-decision'\n"
    if (!source.startsWith(imports)) source = imports + source
    edit('              content: segment, visibleMessage: true, userInitiated: message.userInitiated === true,', '              content: segment, visibleMessage: true, userInitiated: message.userInitiated === true,\n              ...(normalizeVoiceDecision(message.voice) ? { mobileVoice: message.voice } : {}),')
    for (const [receiver, channel, label] of [['session.bot', 'session.channelId', 'private-session-send'], ['bot', 'privateChannelId', 'private-bot-send']]) {
      const original = label === 'private-session-send' ? 'session.send(outgoingContent)' : 'bot.sendMessage(privateChannelId, outgoingContent)'
      edit(`const receipt = await withTransportTimeout(${original}, '${label}')`, `const sendText = () => withTransportTimeout(${receiver}.platform === 'mobile-local'
            ? ${receiver}.sendMessage(${channel}, outgoingContent, undefined, { mobileVoice: message.voice, mobileTraceEntry: message.scriptEvent?.scriptEntryId, mobileStreamId: message.mobileStreamId })
            : ${original}, '${label}')
          const receipt = await (svc.config.model.mobileOneBotVoiceDelivery?.(${receiver}, ${channel}, outgoingContent, message.voice?.willingness, sendText) ?? sendText())`)
    }
    edit("const receipt = await withTransportTimeout(bot.sendMessage(transportGroupId, outgoing), 'group-send')", "const sendText = () => withTransportTimeout(bot.sendMessage(transportGroupId, outgoing), 'group-send')\n          const receipt = await (svc.config.model.mobileOneBotVoiceDelivery?.(bot, transportGroupId, outgoing, control?.voice?.willingness, sendText) ?? sendText())")
  }
  if (kind === 'intents') {
    const imports = "import { normalizeVoiceDecision } from '../../../runtime/voice-decision'\n"
    if (!source.startsWith(imports)) source = imports + source
    edit('            automaticDelivery,\n            ...restoreDesktopContext(intent.payload),', '            automaticDelivery,\n            voice: normalizeVoiceDecision(intent.payload?.mobileVoice),\n            ...restoreDesktopContext(intent.payload),')
  }
  if (kind === 'service') {
    edit('    if (commit) {\n      const validation = validateScriptCommit', '    if (commit) {\n      persistVoiceDecision(commit, raw.voice)\n      const validation = validateScriptCommit')
    edit('      content: current.content,\n', '      content: current.content,\n      voice: normalizeVoiceDecision(current.event.metadata?.mobileVoice),\n')
    const imports = "import { normalizeVoiceDecision, persistVoiceDecision } from '../../../runtime/voice-decision'\n"
    if (!source.startsWith(imports)) source = imports + source
  }
  if (kind === 'private-bubbles') {
    edit('      ...restoreDesktopContext(intent.payload), scriptEvent:', '      ...restoreDesktopContext(intent.payload), voice: normalizeVoiceDecision(job.voice), scriptEvent:')
    edit('return { intent, plan, ref, story, participant }', 'return { intent, plan, ref, story, participant, voice: intent.payload.mobileVoice }')
    edit('      userInitiated: message.userInitiated === true,', '      userInitiated: message.userInitiated === true,\n      ...(normalizeVoiceDecision(message.voice) ? { mobileVoice: message.voice } : {}),')
    const imports = "import { normalizeVoiceDecision } from '../../../../runtime/voice-decision'\n"
    if (!source.startsWith(imports)) source = imports + source
  }
  if (kind === 'group-actions') {
    for (const [src, mode] of [['src', 'url'], ['fileSrc', 'file']]) {
      const send = `session.bot.sendMessage(channelId, h('img', { ${src === 'src' ? 'src' : 'src: fileSrc'} }))`
      edit(`await withTransportTimeout(${send}, 'sticker-${mode}-send')`, `const fallback = () => ${send}\n          await withTransportTimeout(svc.config.model.mobileStickerDelivery?.(session.bot, channelId, ${src}, !!groupId, fallback) ?? fallback(), 'sticker-${mode}-send')`)
    }
  }
  return source
}

export const oneBotVoiceOverlay = {
  name: 'mobile-onebot-voice',
  setup(build) {
    build.onLoad({ filter: /[\\/]upstream[\\/]hds-interlude[\\/]src[\\/](service|narrator|intents|group-actions|delivery[\\/](pipeline|private-bubbles)|narrative[\\/]turn-executor)\.ts$/ }, async ({ path }) => {
      const kind = path.split(/[\\/]/).at(-1).replace('.ts', '')
      return { contents: withMessageDiagnostics(withOneBotVoice(await readFile(path, 'utf8'), kind), kind), loader: 'ts' }
    })
  },
}
