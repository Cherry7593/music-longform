import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import sharp from 'sharp'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadAudio, downloadImage } from '../../src/main/downloads'

const { dns, nativeRequest } = vi.hoisted(() => ({ dns: vi.fn(), nativeRequest: vi.fn() }))
vi.mock('node:dns/promises', () => ({ lookup: dns }))
vi.mock('node:https', () => ({ request: nativeRequest }))

let root: string
let directory: string
let png: Buffer
const url = 'https://cdn.example.com/music?signature=unit-only'
const mp3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413)])
function wav(): Buffer {
  const bytes = Buffer.alloc(46)
  bytes.write('RIFF', 0); bytes.writeUInt32LE(38, 4); bytes.write('WAVE', 8)
  bytes.write('fmt ', 12); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(44100, 24); bytes.writeUInt32LE(88200, 28)
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(2, 40)
  return bytes
}
const response = (bytes: Buffer, headers?: HeadersInit) => new Response(new Uint8Array(bytes), { headers })
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } })
const publicDNS = [{ address: '8.8.8.8', family: 4 }]
function nativeResponse(bytes: Buffer, statusCode: number, mime: string) {
  nativeRequest.mockImplementation((_options: unknown, callback: (response: IncomingMessage) => void) => {
    const stream = Object.assign(Readable.from([bytes]), { statusCode, headers: { 'content-type': mime } })
    return Object.assign(new EventEmitter(), { end: () => callback(stream as IncomingMessage) })
  })
}
function expectAnonymous(init?: RequestInit) {
  expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'manual' })
  expect(new Headers(init?.headers).has('authorization')).toBe(false)
}

beforeAll(async () => { png = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#bc7833' } }).png().toBuffer() })
beforeEach(async () => {
  if (!process.env.PI_SCRATCH_DIR) throw new Error('PI_SCRATCH_DIR is required for isolated disk tests')
  root = await mkdtemp(join(process.env.PI_SCRATCH_DIR, 'canvas-downloads-'))
  directory = join(root, '中文 项目')
  await mkdir(directory)
  dns.mockReset().mockResolvedValue(publicDNS)
  nativeRequest.mockReset().mockImplementation(() => { throw new Error('unexpected production transport in test') })
})
afterEach(async () => { vi.useRealTimers(); vi.restoreAllMocks(); if (root) await rm(root, { recursive: true, force: true }) })

describe.each([
  { kind: 'audio', download: downloadAudio, url, folder: 'audio', ext: 'mp3', mime: 'audio/mpeg', bytes: () => mp3, mib: 80,
    denied: '音频下载被服务拒绝或链接已过期', network: '音频下载连接失败或超过 90 秒，请检查网络后重试下载。' },
  { kind: 'image', download: downloadImage, url: 'https://cdn.example.com/signed.png?signature=fixture-secret', folder: 'images', ext: 'png', mime: 'image/png', bytes: () => png, mib: 40,
    denied: '图片下载被拒绝或链接已过期。图片可能已计费', network: '图片下载连接失败或超过 90 秒；未重新生成，请检查网络及服务商后台。' }
])('$kind download transport', ({ kind, download, url, folder, ext, mime, bytes, mib, denied, network }) => {
  const run = (fetcher?: typeof fetch, id = randomUUID()) => download(url, directory, id, fetcher)
  const files = () => readdir(join(directory, folder))

  it.each([
    'http://example.com/a', 'file:///secret', 'file:///a', 'data:audio/mpeg;base64,aA==', 'data:image/png;base64,aA==',
    'https://user:password@example.com/a', 'https://user:pw@example.com/a', 'https://host.local/a',
    'https://localhost/a', 'https://localhost./a', 'https://a.localhost/a', 'https://intranet/a', 'https://a.local/a',
    'https://127.0.0.1/a', 'https://127.1/a', 'https://2130706433/a', 'https://0x7f000001/a',
    'https://10.1.2.3/a', 'https://172.16.0.1/a', 'https://192.168.1.1/a', 'https://169.254.169.254/a',
    'https://100.64.1.1/a', 'https://0.0.0.0/a', 'https://224.0.0.1/a', 'https://example.com:8443/a',
    'https://[::1]/a', 'https://[::ffff:127.0.0.1]/a', 'https://[fc00::1]/a', 'https://[fe80::1]/a', 'https://[2001:db8::1]/a'
  ])('rejects unsafe URL %s before network or files', async unsafe => {
    const fetcher = vi.fn<typeof fetch>()
    await expect(download(unsafe, directory, randomUUID(), fetcher)).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
    expect(nativeRequest).not.toHaveBeenCalled()
    expect(dns).not.toHaveBeenCalled()
    expect(await readdir(directory)).toEqual([])
  })

  it.each([
    { location: undefined, address: '192.168.0.1' },
    { location: 'https://other.example.com/private', address: '10.0.0.1' }
  ])('rejects mixed DNS results ($address, redirect: $location)', async ({ location, address }) => {
    const fetcher = vi.fn<typeof fetch>()
    if (location) {
      dns.mockResolvedValueOnce(publicDNS)
      fetcher.mockResolvedValueOnce(redirect(location))
    }
    dns.mockResolvedValue([...publicDNS, { address, family: 4 }])
    await expect(run(fetcher)).rejects.toThrow('非公网')
    expect(fetcher).toHaveBeenCalledTimes(location ? 1 : 0)
    expect(dns).toHaveBeenCalledTimes(location ? 2 : 1)
    for (const [, init] of fetcher.mock.calls) expectAnonymous(init)
    expect(await files()).toEqual([])
  })

  it('rejects redirects to private IP literals before a second request', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(redirect('https://169.254.169.254/secret'))
    await expect(run(fetcher)).rejects.toThrow('公网')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await files()).toEqual([])
  })

  it('pins the validated IP while retaining TLS identity, without API credentials', async () => {
    nativeResponse(bytes(), 200, mime)
    await run()
    const options = nativeRequest.mock.calls[0][0]
    expect(options).toMatchObject({ hostname: '8.8.8.8', servername: 'cdn.example.com', agent: false, headers: { Host: 'cdn.example.com', Accept: `${kind}/*, application/octet-stream` } })
    expect(new Headers(options.headers).has('authorization')).toBe(false)
    expect(options).not.toHaveProperty('auth')
    expect(dns).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed native HTTP responses without retry or an uncaught exception', async () => {
    nativeResponse(Buffer.alloc(0), 999, mime)
    await expect(run()).rejects.toThrow('无效响应')
    expect(nativeRequest).toHaveBeenCalledTimes(1)
    expect(await files()).toEqual([])
  })

  it('follows a safe relative redirect without credentials on either hop', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(redirect('/next', 307)).mockResolvedValueOnce(response(bytes()))
    await run(fetcher)
    expect(fetcher.mock.calls[1][0]).toBe('https://cdn.example.com/next')
    for (const [, init] of fetcher.mock.calls) expectAnonymous(init)
  })

  it('caps redirects at three', async () => {
    const loop = vi.fn<typeof fetch>().mockImplementation(async () => redirect('/again'))
    await expect(run(loop)).rejects.toThrow('跳转次数')
    expect(loop).toHaveBeenCalledTimes(4)
    expect(await files()).toEqual([])
  })

  it.each([401, 403, 404, 429, 503])('reports HTTP %i without retrying', async status => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }))
    await expect(run(fetcher)).rejects.toThrow(denied)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await files()).toEqual([])
  })

  it('reports network failure after three attempts', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('network error with private diagnostic'))
    await expect(run(fetcher)).rejects.toThrow(network)
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(await files()).toEqual([])
  })

  it('recovers a network read failure without retaining partial bytes', async () => {
    const stream = new ReadableStream({ start(c) { c.enqueue(bytes()) }, pull(c) { c.error(new TypeError('disconnected')) } })
    const id = randomUUID()
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(stream)).mockResolvedValueOnce(response(bytes()))
    await run(fetcher, id)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(await files()).toEqual([`${id}.${ext}`])
    expect(await readFile(join(directory, folder, `${id}.${ext}`))).toEqual(bytes())
  })

  it('cancels a stalled stream at the overall 90-second deadline', async () => {
    vi.useFakeTimers()
    let started!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    const cancel = vi.fn()
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => { started(); return new Response(new ReadableStream({ cancel })) })
    const assertion = expect(run(fetcher)).rejects.toThrow(network)
    await ready
    await vi.advanceTimersByTimeAsync(89_999)
    expect(cancel).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await assertion
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(await files()).toEqual([])
  })

  it.each(['header', 'stream'])('enforces the byte limit from the %s and cancels the body', async source => {
    const chunk = new Uint8Array(1024 * 1024)
    const cancel = vi.fn()
    let pulls = 0
    const stream = new ReadableStream({
      pull(c) {
        pulls++
        if (pulls <= mib) c.enqueue(chunk)
        else if (pulls === mib + 1) c.enqueue(chunk.subarray(0, 1))
        else c.close()
      },
      cancel
    }, { highWaterMark: 0 })
    const headers = source === 'header' ? { 'content-length': String(mib * chunk.length + 1) } : undefined
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { headers }))
    await expect(run(fetcher)).rejects.toThrow('过大')
    expect(pulls).toBe(source === 'header' ? 0 : mib + 1)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await files()).toEqual([])
  })

  it('rejects unsafe IDs, relative paths and escaping junctions before any request', async () => {
    const fetcher = vi.fn<typeof fetch>()
    await expect(download(url, directory, '../escape', fetcher)).rejects.toThrow('标识')
    await expect(download(url, 'relative', randomUUID(), fetcher)).rejects.toThrow('绝对路径')
    const outside = join(root, 'outside')
    await mkdir(outside)
    await symlink(outside, join(directory, folder), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(run(fetcher)).rejects.toThrow('不安全')
    expect(fetcher).not.toHaveBeenCalled()
    expect(await readdir(outside)).toEqual([])
  })
})

describe('audio content', () => {
  it.each(['mp3', 'wav'] as const)('detects %s from bytes rather than a misleading URL extension', async extension => {
    const id = randomUUID()
    const bytes = extension === 'mp3' ? mp3 : wav()
    const fetcher = async () => response(bytes, { 'content-type': 'application/octet-stream' })
    expect(await downloadAudio(`${url}&file=wrong.html`, directory, id, fetcher)).toEqual({ fileName: `audio/${id}.${extension}` })
    expect(await readFile(join(directory, 'audio', `${id}.${extension}`))).toEqual(bytes)
    expect(await readdir(join(directory, 'audio'))).toEqual([`${id}.${extension}`])
  })

  it('skips a padded odd-sized WAV chunk but rejects a truncated data chunk', async () => {
    const junk = Buffer.from('JUNK\x01\0\0\0x\0', 'binary')
    const bytes = Buffer.concat([wav().subarray(0, 12), junk, wav().subarray(12)])
    bytes.writeUInt32LE(bytes.length - 8, 4)
    const id = randomUUID()
    await downloadAudio(url, directory, id, async () => response(bytes))
    await expect(downloadAudio(url, directory, randomUUID(), async () => response(bytes.subarray(0, -1)))).rejects.toThrow('不是受支持')
    expect(await readdir(join(directory, 'audio'))).toEqual([`${id}.wav`])
  })

  it('supports an ID3 header followed by a valid MP3 frame', async () => {
    const id = randomUUID()
    const bytes = Buffer.concat([Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 0, 0]), mp3])
    expect(await downloadAudio(url, directory, id, async () => response(bytes))).toEqual({ fileName: `audio/${id}.mp3` })
  })

  it.each([
    ['<html>error</html>', 'audio/mpeg'], ['ID3<html>error</html>', 'application/octet-stream'], ['{}', 'application/json']
  ])('rejects non-audio content %s even with a misleading MIME type', async (body, contentType) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { headers: { 'content-type': contentType } }))
    await expect(downloadAudio(url, directory, randomUUID(), fetcher)).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await readdir(join(directory, 'audio'))).toEqual([])
  })

  it('rejects a truncated MPEG frame even when its four-byte header is valid', async () => {
    await expect(downloadAudio(url, directory, randomUUID(), async () => response(mp3.subarray(0, 4)))).rejects.toThrow('不是受支持')
    expect(await readdir(join(directory, 'audio'))).toEqual([])
  })
})
