import { LIBRARY_LIMITS } from '../storage/library-validation'

type Json = Record<string, unknown>
export function object(value: unknown): value is Json { return !!value && typeof value === 'object' && !Array.isArray(value) }
/** FFprobe JSON naming the forced demuxer, with 1..maximum object streams. Throws a plain Error for callers to rewrap. */
export function probeJson(stdout: string, container: string, maximum: number): { format: Json; streams: Json[] } {
  const raw: unknown = JSON.parse(stdout)
  if (!object(raw) || !object(raw.format) || typeof raw.format.format_name !== 'string' || !raw.format.format_name.split(',').includes(container)
    || !Array.isArray(raw.streams) || !raw.streams.length || raw.streams.length > maximum || !raw.streams.every(object)) throw new Error('container')
  return { format: raw.format, streams: raw.streams as Json[] }
}
export function audioOutOfBounds(stream: Json): boolean {
  return typeof stream.channels !== 'number' || !Number.isInteger(stream.channels) || stream.channels < 1 || stream.channels > 64
    || typeof stream.sample_rate !== 'string' || !/^\d+$/.test(stream.sample_rate) || Number(stream.sample_rate) < 1 || Number(stream.sample_rate) > 768000
}
/** A full decode must be positive, in limit, and within max(1 s, 1%) of the probed duration. */
export function decodeMismatch(decoded: number, probed: number): boolean { return !(decoded > 0) || decoded > LIBRARY_LIMITS.durationSeconds || Math.abs(decoded - probed) > Math.max(1, probed * 0.01) }
function seconds(value: unknown): number | undefined {
  if (value === undefined || value === 'N/A') return undefined
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) throw new Error('invalid duration')
  const result = Number(value)
  if (!Number.isFinite(result) || result <= 0 || result > LIBRARY_LIMITS.durationSeconds) throw new Error('duration limit')
  return result
}
/** Exactly one bounded audio stream (cover art allowed). Both durations must parse; the stream's wins. Codec policy stays with callers. */
export function probeAudio(stdout: string, container: string): { audio: Json; seconds: number } {
  const { format, streams } = probeJson(stdout, container, 8)
  const audio = streams.filter(stream => stream.codec_type === 'audio')
  if (audio.length !== 1 || streams.some(stream => stream.codec_type !== 'audio' && !(stream.codec_type === 'video' && object(stream.disposition) && stream.disposition.attached_pic === 1))) throw new Error('streams')
  if (audioOutOfBounds(audio[0])) throw new Error('audio bounds')
  const containerSeconds = seconds(format.duration)
  const duration = seconds(audio[0].duration) ?? containerSeconds
  if (!duration) throw new Error('no duration')
  return { audio: audio[0], seconds: duration }
}
