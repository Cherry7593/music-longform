import { globSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import path from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const root = path.resolve('src')
const layer = (file: string) => path.relative(root, file).split(path.sep)[0]
function dependencies(file: string, source: string): string[] {
  // This graph audits explicit imports. Do not silently accept a Vite-discovered module tree.
  if (source.includes('glob')) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest)
    const check = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && ts.isMetaProperty(node.expression) && node.name.text === 'glob') throw new Error(`${file}: import.meta.glob needs a dependency graph check`)
      ts.forEachChild(node, check)
    }
    check(ast)
  }
  const deps: string[] = [], from = layer(file)
  for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
    const spec = fileName.split('?')[0]
    if ((from === 'shared' || from === 'renderer') && (isBuiltin(spec) || spec === 'electron' || spec.startsWith('electron/'))) throw new Error(`${file} → ${spec}`)
    if (!spec.startsWith('.')) continue
    const resolved = ts.resolveModuleName(spec, file, { moduleResolution: ts.ModuleResolutionKind.Bundler }, ts.sys).resolvedModule
    if (!resolved) continue // Non-TS resources such as CSS and the built-in Markdown templates.
    const target = path.resolve(resolved.resolvedFileName)
    if (layer(target) !== from && layer(target) !== 'shared') throw new Error(`Layer violation: ${file} → ${target}`)
    deps.push(target)
  }
  return deps
}

it('does not let Vite resource queries or implicit glob imports hide a layer crossing', () => {
  const file = path.join(root, 'renderer', 'App.tsx')
  expect(() => dependencies(file, "import text from '../main/workbench-ipc.ts?raw'")).toThrow('Layer violation')
  expect(() => dependencies(file, "import.meta.glob('../main/*.ts')")).toThrow('import.meta.glob')
})

it('keeps the Electron layers separate and the local TypeScript import graph acyclic (including type imports)', () => {
  const graph = new Map<string, string[]>()
  for (const name of globSync('**/*.{ts,tsx}', { cwd: root })) {
    const file = path.resolve(root, name)
    graph.set(file, dependencies(file, readFileSync(file, 'utf8')))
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
