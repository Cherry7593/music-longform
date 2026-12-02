import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

/** FFmpeg prefix shared by the V4 benchmark harnesses. */
export const benchmarkFfmpegBase = ['-hide_banner', '-nostdin', '-n', '-v', 'error', '-threads', '2', '-filter_threads', '2']

// Fixed synthetic benchmark corpus: group N = one picture + two whole-song tones. Bytes must stay identical across runs.
export const corpusFrequencies = group => [220 + group * 220, 330 + group * 220]
export const writeCorpusImage = (file, group) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${['#cc3366', '#3366cc', '#33aa66'][group]}"/><circle cx="180" cy="190" r="90" fill="#eeee99"/><path d="M300 70L570 400H340Z" fill="#333344"/></svg>`)).png().toFile(file)
export const corpusSongArgs = (frequency, seconds, file) => [...benchmarkFfmpegBase, '-f', 'lavfi', '-i', `sine=frequency=${frequency}:sample_rate=48000:duration=${seconds}`, '-ac', '2', '-c:a', 'flac', file]
/** 0.25s of the first audio stream at `at` seconds as mono 48 kHz f32le PCM. */
export const toneSampleArgs = (file, at, output) => [...benchmarkFfmpegBase, '-ss', String(at), '-i', file, '-t', '0.25', '-map', '0:a:0', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_f32le', '-f', 'f32le', output]

/** Single-bin DFT magnitude of `hz` in mono 48 kHz f32le PCM. */
export function amplitude(data, hz) {
  const n = data.length / 4
  let re = 0, im = 0
  for (let i = 0; i < n; i++) { const value = data.readFloatLE(i * 4), phase = 2 * Math.PI * hz * i / 48000; re += value * Math.cos(phase); im += value * Math.sin(phase) }
  return 2 * Math.hypot(re, im) / n
}

/** Time during which at least two distinct ids are active, and the peak number of active ids. Rows: { id, start, end }. */
export function overlap(rows) {
  const points = rows.flatMap(({ id, start, end }) => [{ at: start, id, delta: 1 }, { at: end, id, delta: -1 }]).sort((a, b) => a.at - b.at || a.delta - b.delta)
  const active = new Map()
  let previous = points[0]?.at ?? 0, overlapMs = 0, peak = 0
  for (const point of points) {
    if (active.size > 1) overlapMs += point.at - previous
    const count = (active.get(point.id) ?? 0) + point.delta
    if (count) active.set(point.id, count); else active.delete(point.id)
    peak = Math.max(peak, active.size); previous = point.at
  }
  return { overlapMs, peak }
}

/** File bytes below `directory`, never following symlinks. With `select`, only entries whose name matches (at any depth) count, including everything beneath them. */
export async function treeBytes(directory, select) {
  let total = 0
  for (const entry of await fs.readdir(directory, { withFileTypes: true }).catch(() => [])) {
    if (entry.isSymbolicLink()) continue
    const file = path.join(directory, entry.name), counted = !select || select(entry.name)
    if (entry.isDirectory()) total += await treeBytes(file, counted ? undefined : select)
    else if (counted) total += (await fs.stat(file).catch(() => ({ size: 0 }))).size
  }
  return total
}

/** Pipeline stage implied by a production FFmpeg call's output name/flags; used to time the frozen baseline. */
export function ffmpegToolStage(argv) {
  const output = path.basename(argv.at(-1) ?? '')
  if (/^prepared-/.test(output)) return 'audio'
  if (/^(body-|join-|fade-|master\.wav)/.test(output)) return 'mix'
  if (output === 'video.partial.mp4') return 'encode'
  if (argv.includes('-xerror')) return 'validate'
  return undefined
}
