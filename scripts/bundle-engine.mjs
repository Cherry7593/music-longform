import { build } from 'esbuild'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/**
 * Bundle `contents` (an export list) into a CJS file and load it. resolveDir defaults to the
 * caller's current working directory at call time. sharp stays external unless disabled.
 */
export async function bundleEngine(output, contents, { resolveDir = path.resolve('.'), target = 'node24', externalSharp = true } = {}) {
  const sharpEntry = externalSharp ? require.resolve('sharp') : undefined
  await build({ stdin: { contents, resolveDir }, outfile: output, bundle: true, platform: 'node', format: 'cjs', target,
    ...(sharpEntry ? { alias: { sharp: sharpEntry }, external: [sharpEntry] } : {}), logLevel: 'silent' })
  return require(output)
}
