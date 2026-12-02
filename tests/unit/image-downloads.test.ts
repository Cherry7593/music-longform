import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { downloadImage, saveImage, saveImageBytes } from '../../src/main/downloads'

let root: string
// A public IP literal needs no DNS; all format tests inject the response bytes.
const url = 'https://8.8.8.8/signed.png?signature=fixture-secret'
const picture = () => sharp({ create: { width: 32, height: 24, channels: 3, background: '#bc7833' } })
const serve = (bytes: Buffer, mime = 'application/octet-stream') => async () =>
  new Response(new Uint8Array(bytes), { headers: { 'content-type': mime } })
beforeEach(async () => {
  if (!process.env.PI_SCRATCH_DIR) throw new Error('isolated scratch required')
  root = await mkdtemp(join(process.env.PI_SCRATCH_DIR, 'sf-图片 下载-'))
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

describe('image content', () => {
  it.each(['png', 'jpeg', 'webp'] as const)('fully decodes %s, keeps original bytes and metadata, detects format instead of trusting URL/MIME', async format => {
    const bytes = await picture().withMetadata({ density: 96 }).toFormat(format).toBuffer()
    const id = randomUUID()
    const saved = await downloadImage(url, root, id, serve(bytes))
    expect(saved).toEqual({ fileName: `images/${id}.${format === 'jpeg' ? 'jpg' : format}`, width: 32, height: 24, format })
    expect(await readFile(join(root, saved.fileName))).toEqual(bytes)
  })

  it.each(['png', 'jpeg', 'webp'] as const)('refuses a truncated %s even if its header is recognized', async format => {
    const bytes = await picture().toFormat(format).toBuffer()
    const broken = bytes.subarray(0, Math.floor(bytes.length / 2))
    await expect(downloadImage(url, root, randomUUID(), serve(broken))).rejects.toThrow('图片损坏')
    expect(await readdir(join(root, 'images'))).toEqual([])
  })

  it('refuses HTML, JSON, SVG and GIF even under a PNG filename/MIME', async () => {
    for (const bytes of [Buffer.from('<html>denied</html>'), Buffer.from('{}'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"/>'), await picture().gif().toBuffer()]) {
      await expect(downloadImage(url, root, randomUUID(), serve(bytes, 'image/png'))).rejects.toThrow('图片损坏')
    }
    expect(await readdir(join(root, 'images'))).toEqual([])
  })

  it.each([[8193, 1], [4097, 4097]])('rejects excessive image dimensions or area: %i × %i', async (width, height) => {
    const bytes = await sharp({ create: { width, height, channels: 3, background: '#fff' } }).png().toBuffer()
    await expect(saveImageBytes(bytes, root, randomUUID())).rejects.toThrow('尺寸超限')
    expect(await readdir(root)).toEqual([])
  })

  it('cleans temporary files after a failed JPEG commit', async () => {
    const id = randomUUID()
    await mkdir(join(root, 'images', `${id}.jpg`), { recursive: true })
    await expect(saveImageBytes(await picture().jpeg().toBuffer(), root, id)).rejects.toThrow('保存失败')
    expect(await readdir(join(root, 'images'))).toEqual([`${id}.jpg`])
  })
})

describe('saveImage', () => {
  const png = async () => (await sharp({ create: { width: 16, height: 9, channels: 3, background: '#357' } }).png().toBuffer()).toString('base64')

  it('validates PNG and returns an atomic relative images path', async () => {
    const id = randomUUID()
    const base64 = await png()
    expect(await saveImage(base64, root, id)).toEqual({ fileName: `images/${id}.png`, format: 'png', width: 16, height: 9 })
    expect(await readFile(join(root, 'images', `${id}.png`))).toEqual(Buffer.from(base64, 'base64'))
    expect(await readdir(join(root, 'images'))).toEqual([`${id}.png`])
  })

  it.each(['', 'not base64', 'aA=', 'aA===', 'aA==\n', 'data:image/png;base64,aA==', 'AB==', Buffer.from('not png').toString('base64')])('rejects malformed base64/PNG %s before creating folders', async (base64) => {
    await expect(saveImage(base64, root, randomUUID())).rejects.toThrow()
    expect(await readdir(root)).toEqual([])
  })

  it('bounds images at 40 MB before decoding', async () => {
    await expect(saveImage('A'.repeat(4 * Math.ceil(40 * 1024 * 1024 / 3) + 4), root, randomUUID())).rejects.toThrow('40 MB')
    expect(await readdir(root)).toEqual([])
  })

  it('rejects UUID traversal and image junctions, and cleans temporary files after failed commits', async () => {
    const base64 = await png()
    await expect(saveImage(base64, root, '../escape')).rejects.toThrow('标识')
    const outside = join(root, 'outside')
    await mkdir(outside)
    await symlink(outside, join(root, 'images'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(saveImage(base64, root, randomUUID())).rejects.toThrow('不安全')
    expect(await readdir(outside)).toEqual([])
    await rm(join(root, 'images'))
    await mkdir(join(root, 'images'))
    const id = randomUUID()
    await mkdir(join(root, 'images', `${id}.png`))
    await expect(saveImage(base64, root, id)).rejects.toThrow('保存失败')
    expect(await readdir(join(root, 'images'))).toEqual([`${id}.png`])
  })
})
