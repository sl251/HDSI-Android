import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { patchMobile } from './patch-mobile-hds.mjs'

export const upstreamTag = '1.0.1'
export const upstreamTagObject = '27a81cd9d9ea2bda7d40940b240af8f6db3d33c6'
export const upstreamCommit = 'cafc0717f2754777e631a4937d2d62c5b1bd649a'
const check = process.argv.includes('--check')
const [source] = process.argv.slice(2).filter(argument => argument !== '--check')
const checkout = resolve(source ?? '.references/HDS-Interlude')
const destination = resolve('upstream/hds-interlude')
if (!existsSync(checkout)) {
  mkdirSync(dirname(checkout), { recursive: true })
  execFileSync('git', ['clone', '--depth=1', '--branch', upstreamTag, '--no-checkout',
    'https://github.com/ISEKAI-MomoiCore/HDS-Interlude.git', checkout], { stdio: 'inherit' })
}
// Read the fixed Git object, never a potentially modified checkout. Fail before
// touching the vendor tree if this clone does not contain the expected commit.
const commit = execFileSync('git', ['-C', checkout, 'rev-parse', `refs/tags/${upstreamTag}^{commit}`], { encoding: 'utf8' }).trim()
if (commit !== upstreamCommit) throw new Error(`Unexpected ${upstreamTag} commit: ${commit}`)
const tag = execFileSync('git', ['-C', checkout, 'rev-parse', `refs/tags/${upstreamTag}`], { encoding: 'utf8' }).trim()
if (tag !== upstreamTagObject) throw new Error(`Unexpected ${upstreamTag} tag object: ${tag}`)
const archive = execFileSync('git', ['-C', checkout, 'archive', upstreamCommit], { maxBuffer: 64 * 1024 * 1024 })
if (check) {
  const staged = mkdtempSync(resolve(tmpdir(), 'hdsi-vendor-check-'))
  try {
    execFileSync('tar', ['-x', '-C', staged], { input: archive })
    patchMobile(resolve(staged, 'src'))
    patchMobile(resolve(staged, 'src'))
    execFileSync('diff', ['-qr', staged, destination], { stdio: 'inherit' })
    console.log(`Verified HDS ${upstreamTag} at ${upstreamCommit} and byte-identical mobile replay`)
  } finally { rmSync(staged, { recursive: true, force: true }) }
} else {
  rmSync(destination, { recursive: true, force: true })
  mkdirSync(destination, { recursive: true })
  execFileSync('tar', ['-x', '-C', destination], { input: archive })
  console.log(`Vendored HDS ${upstreamTag} at ${upstreamCommit}; replay scripts/patch-mobile-hds.mjs`)
}
