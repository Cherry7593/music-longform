import { globSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import path from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

it('keeps the Electron layers separate and the local TypeScript import graph acyclic (including type imports)', () => {
  const root = path.resolve('src')
  const layer = (file: string) => path.relative(root, file).split(path.sep)[0]
  const graph = new Map<string, string[]>()
  for (const file of globSync('**/*.{ts,tsx}', { cwd: root })) graph.set(path.resolve(root, file), [])
  for (const [file, edges] of graph) {
    const from = layer(file)
    for (const { fileName: spec } of ts.preProcessFile(readFileSync(file, 'utf8'), true, true).importedFiles) {
      if ((from === 'shared' || from === 'renderer') && (isBuiltin(spec) || spec === 'electron' || spec.startsWith('electron/'))) throw new Error(`${file} → ${spec}`)
      if (!spec.startsWith('.')) continue
      const resolved = ts.resolveModuleName(spec, file, { moduleResolution: ts.ModuleResolutionKind.Bundler }, ts.sys).resolvedModule
      if (!resolved) continue // CSS and Vite ?raw resources are not TS modules; tsc checks declarations.
      const target = path.resolve(resolved.resolvedFileName)
      expect(graph.has(target), `${file} → ${target}: dependency outside src`).toBe(true)
      expect([from, 'shared'], `${file} → ${target}: layer violation`).toContain(layer(target))
      edges.push(target)
    }
  }
  const checked = new Set<string>(), stack = new Set<string>()
  const visit = (file: string) => {
    if (checked.has(file)) return
    if (stack.has(file)) throw new Error(`Import cycle: ${[...stack, file].map(f => path.relative(root, f)).join(' → ')}`)
    stack.add(file)
    for (const dep of graph.get(file)!) visit(dep)
    stack.delete(file); checked.add(file)
  }
  for (const file of graph.keys()) visit(file)
})
