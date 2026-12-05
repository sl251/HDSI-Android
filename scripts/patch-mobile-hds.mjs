import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

// Keep the complete mobile delta against pristine 1.0.1 reviewable as a unified
// diff. Each hunk includes context and must match exactly once: upstream drift
// fails loudly instead of silently dropping a mobile integration.
function readPatches(file) {
  const patches = {}
  let name, hunk
  for (const line of readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('diff --git ') || line.startsWith('--- ')) {
      hunk = undefined
      continue
    }
    if (line.startsWith('+++ b/')) {
      name = line.slice(6)
      patches[name] = []
    } else if (line.startsWith('@@ ')) {
      hunk = { before: '', after: '' }
      patches[name].push(hunk)
    } else if (hunk && /^[ +\-]/.test(line)) {
      if (line[0] !== '+') hunk.before += line.slice(1) + '\n'
      if (line[0] !== '-') hunk.after += line.slice(1) + '\n'
    }
  }
  return patches
}
export const mobilePatches = readPatches('./mobile-hds-1.0.1.patch')

export function applyMobilePatches(source, name, patches = mobilePatches) {
  source = source.replace(/\r\n/g, '\n')
  for (const [index, patch] of (patches[name] ?? []).entries()) {
    if (!patch.before) {
      if (source === patch.after) continue
      if (source) throw new Error(`Mobile patch unknown/ambiguous anchor: ${name} #${index + 1}`)
      source = patch.after; continue
    }
    if (source.split(patch.after).length === 2) continue
    if (source.split(patch.before).length !== 2) throw new Error(`Mobile patch unknown/ambiguous anchor: ${name} #${index + 1}`)
    source = source.replace(patch.before, () => patch.after)
  }
  return source
}

export function patchMobile(directory = 'upstream/hds-interlude/src') {
  // Validate the entire replay before writing any file.
  const outputs = []
  for (const [name, patches] of Object.entries(mobilePatches)) {
    const path = resolve(directory, name)
    const source = !existsSync(path) && patches[0]?.before === '' ? '' : readFileSync(path, 'utf8')
    outputs.push([path, applyMobilePatches(source, name)])
  }
  for (const [path, source] of outputs) writeFileSync(path, source)
  console.log('Applied HDS 1.0.1 mobile patch')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) patchMobile(process.argv[2] ?? 'upstream/hds-interlude/src')
