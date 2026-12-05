import React, { useEffect, useState } from 'react'
import type { NativeBridge } from '../../packages/contracts'

export function PowerSettings({ bridge, notify }: { bridge: NativeBridge; notify: (text: string) => void }) {
  const [mode, setMode] = useState<'continuous' | 'balanced'>(), [busy, setBusy] = useState(false)
  useEffect(() => { let disposed = false; void bridge.powerSettings?.().then(value => { if (!disposed) setMode(value.mode) }).catch(() => {}); return () => { disposed = true } }, [bridge])
  if (!mode || !bridge.savePowerSettings) return null
  return <section className="panel"><h2>后台与电量</h2><label>运行方式<select aria-label="后台运行方式" value={mode} disabled={busy} onChange={async event => {
    const next = event.target.value as typeof mode; setBusy(true)
    try { setMode((await bridge.savePowerSettings!({ mode: next })).mode); notify('后台运行方式已保存，即时生效。') }
    catch (error) { notify(error instanceof Error ? error.message : '保存失败') } finally { setBusy(false) }
  }}><option value="continuous">持续在线</option><option value="balanced">节省电量</option></select></label>
    <p className="caption">持续在线会保持 CPU 唤醒，耗电较高。</p>
    <p className="caption">节省电量最多保活 10 分钟，随后锁屏回复、主动联系和 QQ 消息可能延迟；回到前台恢复。</p>
  </section>
}
