/**
 * Every fenced `ts` block in every package README must be a COMPLETE, compiling
 * program — imports and all.
 *
 * Extracts each block to a real file and typechecks the lot. Fragments, stale
 * imports, and renamed exports all fail here rather than in a reader's editor.
 *
 * Blocks that are deliberately illustrative rather than runnable must be fenced
 * as ```ts-fragment, which is skipped and reported so the count stays honest.
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const OUT = join(ROOT, '.readme-check')

interface Block {
  readonly file: string
  readonly index: number
  readonly code: string
}

const extract = (markdown: string, file: string): { checked: Block[]; skipped: number } => {
  const checked: Block[] = []
  let skipped = 0
  // Deliberately simple: fenced blocks never nest in these files.
  const fence = /```(ts|ts-fragment)\n([\s\S]*?)```/g
  let match = fence.exec(markdown)
  let index = 0
  while (match !== null) {
    if (match[1] === 'ts-fragment') skipped += 1
    else checked.push({ file, index: index++, code: match[2] ?? '' })
    match = fence.exec(markdown)
  }
  return { checked, skipped }
}

const packages = (await readdir(join(ROOT, 'packages'), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

await rm(OUT, { recursive: true, force: true })
await mkdir(OUT, { recursive: true })

let total = 0
let skippedTotal = 0
for (const name of packages) {
  const path = join(ROOT, 'packages', name, 'README.md')
  const markdown = await Bun.file(path)
    .text()
    .catch(() => '')
  if (markdown.length === 0) {
    console.error(`✗ packages/${name} has no README.md`)
    process.exit(1)
  }
  const { checked, skipped } = extract(markdown, name)
  skippedTotal += skipped
  for (const block of checked) {
    await writeFile(join(OUT, `${name}-${block.index}.ts`), block.code)
    total += 1
  }
  console.log(
    `  packages/${name}: ${checked.length} example(s)${skipped > 0 ? `, ${skipped} fragment(s)` : ''}`,
  )
}

// Map the workspace packages at their SOURCE, so this never depends on a build
// and never silently checks a stale dist.
await writeFile(
  join(OUT, 'tsconfig.json'),
  JSON.stringify(
    {
      extends: join(ROOT, 'tsconfig.base.json'),
      compilerOptions: {
        noUnusedLocals: false,
        // TypeScript 7 removed `baseUrl`, so these are absolute.
        paths: Object.fromEntries(
          packages.flatMap((name) => [
            [`@agent-proxy/${name}`, [join(ROOT, 'packages', name, 'src/index.ts')]],
            [`@agent-proxy/${name}/*`, [join(ROOT, 'packages', name, 'src/*.ts')]],
          ]),
        ),
      },
      include: ['*.ts'],
    },
    null,
    2,
  ),
)

const result = Bun.spawnSync(
  [join(ROOT, 'node_modules/.bin/tsc'), '--noEmit', '-p', join(OUT, 'tsconfig.json')],
  { cwd: ROOT },
)
const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)

if (result.exitCode !== 0) {
  console.error(`\n✗ README examples do not compile:\n${output}`)
  process.exit(1)
}
console.log(
  `\n✓ ${total} README example(s) compile${skippedTotal > 0 ? `, ${skippedTotal} fragment(s) skipped` : ''}`,
)
