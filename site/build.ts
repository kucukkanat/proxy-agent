/**
 * Builds the landing page and docs into one static site.
 *
 * Docs pages are the package READMEs themselves — the ones `bun run check:docs`
 * already compiles — so published documentation cannot drift from documentation
 * that is verified.
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { marked } from 'marked'
import { createCssVariablesTheme, createHighlighter } from 'shiki'

const ROOT = new URL('..', import.meta.url).pathname
const SITE = join(ROOT, 'site')
const OUT = join(SITE, 'dist')

/** Set by CI for project pages, which are served from a `/repo-name/` sub-path. */
const BASE = process.env['SITE_BASE'] ?? ''

interface Page {
  readonly slug: string
  readonly title: string
  readonly group: string
  readonly source: string
}

const PAGES: readonly Page[] = [
  { slug: 'index', title: 'Overview', group: 'Getting started', source: 'site/docs/overview.md' },
  {
    slug: 'quickstart',
    title: 'Quickstart',
    group: 'Getting started',
    source: 'site/docs/quickstart.md',
  },
  {
    slug: 'concepts',
    title: 'How it works',
    group: 'Getting started',
    source: 'site/docs/concepts.md',
  },
  {
    slug: 'core',
    title: '@agent-proxy/core',
    group: 'Packages',
    source: 'packages/core/README.md',
  },
  {
    slug: 'node',
    title: '@agent-proxy/node',
    group: 'Packages',
    source: 'packages/node/README.md',
  },
  { slug: 'eve', title: '@agent-proxy/eve', group: 'Packages', source: 'packages/eve/README.md' },
  {
    slug: 'orbs',
    title: '@agent-proxy/orbs',
    group: 'Packages',
    source: 'packages/orbs/README.md',
  },
  {
    slug: 'testkit',
    title: '@agent-proxy/testkit',
    group: 'Packages',
    source: 'packages/testkit/README.md',
  },
]

const href = (path: string): string => `${BASE}${path}`

// ── syntax highlighting ──────────────────────────────────────────────────────
// Highlighting happens at build time, so the site ships no highlighter runtime.
// The CSS-variables theme keeps the palette in style.css with every other design
// token, rather than baking hex codes into the generated markup.
const LANGS = ['ts', 'js', 'json', 'sh', 'html', 'css'] as const
/** Fence languages the docs use that Shiki knows under a different name. */
const LANG_ALIASES: Readonly<Record<string, string>> = {
  bash: 'sh',
  shell: 'sh',
  console: 'sh',
  javascript: 'js',
  typescript: 'ts',
  tsx: 'ts',
  jsx: 'js',
}

const highlighter = await createHighlighter({
  themes: [createCssVariablesTheme({ name: 'tokens', variablePrefix: '--code-' })],
  langs: [...LANGS],
})

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const COPY_ICON = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
  <rect x="5.75" y="5.75" width="8.5" height="8.5" rx="2" stroke="currentColor" stroke-width="1.4"/>
  <path d="M10.5 3.75A2 2 0 0 0 8.5 1.75H3.75a2 2 0 0 0-2 2V8.5a2 2 0 0 0 2 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
</svg>`

/**
 * A highlighted code block with a copy button. Unknown languages fall back to
 * plain text so an unfamiliar fence renders rather than failing the build.
 */
const codeBlock = (code: string, lang?: string): string => {
  const requested = lang?.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const resolved = LANG_ALIASES[requested] ?? requested
  const known = (LANGS as readonly string[]).includes(resolved)
  const source = code.replace(/\n+$/, '')
  const body = known
    ? highlighter.codeToHtml(source, { lang: resolved, theme: 'tokens' })
    : `<pre><code>${escapeHtml(source)}</code></pre>`

  return `<div class="code-block">
<button class="copy" type="button" data-copy aria-label="Copy code to clipboard">${COPY_ICON}<span data-copy-label>Copy</span></button>
${known ? `<span class="code-lang" aria-hidden="true">${escapeHtml(resolved)}</span>` : ''}
${body}
</div>`
}

const MARK = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
  <circle cx="9" cy="9" r="8" stroke="currentColor" stroke-width="1.25" opacity="0.35"/>
  <circle cx="9" cy="9" r="3.2" fill="currentColor"/>
</svg>`

const nav = (): string => `
<nav class="nav">
  <a class="brand" href="${href('/')}">${MARK}<span>agent-proxy</span></a>
  <div class="nav-links">
    <a href="${href('/docs/')}">Docs</a>
    <a href="${href('/docs/quickstart.html')}">Quickstart</a>
    <a href="https://github.com/kucukkanat/proxy-agent">GitHub</a>
  </div>
</nav>`

const footer = (): string => `
<footer><div class="wrap">
  <span>Built with the Vercel AI SDK. MIT licensed.</span>
  <span><a href="https://github.com/kucukkanat/proxy-agent">github.com/kucukkanat/proxy-agent</a></span>
</div></footer>`

const shell = (options: {
  title: string
  description: string
  body: string
  orbs?: boolean
}): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${options.title}</title>
<meta name="description" content="${options.description}">
<meta name="color-scheme" content="dark">
<meta property="og:title" content="${options.title}">
<meta property="og:description" content="${options.description}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'><circle cx='9' cy='9' r='3.2' fill='white'/></svg>">
<link rel="stylesheet" href="${href('/assets/style.css')}">
${options.orbs === true ? `<script type="module" src="${href('/assets/orbs.js')}"></script>` : ''}
<script type="module" src="${href('/assets/copy.js')}"></script>
</head>
<body>
${nav()}
${options.body}
${footer()}
</body>
</html>`

const sidebar = (current: string): string => {
  const groups = [...new Set(PAGES.map((page) => page.group))]
  return `<aside class="sidebar">${groups
    .map(
      (group) =>
        `<strong>${group}</strong>${PAGES.filter((page) => page.group === group)
          .map((page) => {
            const url = page.slug === 'index' ? href('/docs/') : href(`/docs/${page.slug}.html`)
            const active = page.slug === current ? ` aria-current="page"` : ''
            return `<a href="${url}"${active}>${page.title}</a>`
          })
          .join('')}`,
    )
    .join('')}</aside>`
}

/** Package READMEs link to siblings as `../name`; retarget those at the docs site. */
const retargetLinks = (html: string): string =>
  html.replace(
    /href="\.\.\/([a-z]+)"/g,
    (_, name: string) => `href="${href(`/docs/${name}.html`)}"`,
  )

const landing = (): string => {
  const orb = (state: string, caption: string): string =>
    `<figure><thinking-orbs state="${state}" count="3" size="128"></thinking-orbs><figcaption>${caption}</figcaption></figure>`

  return shell({
    title: 'agent-proxy — serve any AI SDK agent as an OpenAI & Anthropic API',
    description:
      'Plug in a Vercel AI SDK or eve agent. Get OpenAI Chat Completions, Anthropic Messages, and the Responses API — as a plain fetch handler.',
    orbs: true,
    body: `
<main>
  <div class="hero">
    <div class="hero-orbs" aria-hidden="true">
      <thinking-orbs state="thinking" count="5" size="620" speed="0.6"></thinking-orbs>
    </div>
    <div class="wrap hero-inner">
      <span class="eyebrow">${MARK} one fetch handler</span>
      <h1>Your agent,<br>every client's API.</h1>
      <p class="lede">
        Plug in an agent built with the Vercel AI SDK — or with eve — and serve it as
        OpenAI Chat Completions, Anthropic Messages, and the Responses API. Claude Code,
        Cursor, and the official SDKs just work.
      </p>
      <div class="cta">
        <a class="btn btn-primary" href="${href('/docs/quickstart.html')}">Get started</a>
        <a class="btn btn-ghost" href="https://github.com/kucukkanat/proxy-agent">View on GitHub</a>
      </div>
    </div>
  </div>

  <section class="wrap">
    <h2>It is a fetch handler</h2>
    <p class="section-lede">
      <code>createAgentProxy</code> returns <code>(Request) =&gt; Promise&lt;Response&gt;</code>,
      so it already <em>is</em> the middleware. Bun, Deno, Hono, Next.js and Cloudflare
      take it directly; Node needs a one-line bridge.
    </p>
${codeBlock(
  `import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { openai } from '@ai-sdk/openai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

Bun.serve({ fetch: proxy, idleTimeout: 0 })`,
  'ts',
)}
    <p class="section-lede">Now point anything at it:</p>
${codeBlock(
  `ANTHROPIC_BASE_URL=http://localhost:3000 claude -p "explain this repo"

OPENAI_BASE_URL=http://localhost:3000/v1 cursor`,
  'sh',
)}
  </section>

  <section class="wrap">
    <h2>Built for the details that actually break clients</h2>
    <p class="section-lede">
      Conformance is the product. Every rule below is pinned by a test against the
      real <code>openai</code> and <code>@anthropic-ai/sdk</code> clients, over a real port.
    </p>
    <div class="grid">
      <div class="card">
        <h3>Both stream shapes</h3>
        <p>Bare <code>data:</code> frames and a mandatory <code>[DONE]</code> for OpenAI;
        <code>event:</code>-named frames ending at <code>message_stop</code> for Anthropic —
        and never a terminator after an error, which would make the SDK skip it.</p>
      </div>
      <div class="card">
        <h3>Client-side tools</h3>
        <p>Register the caller's tools without an executor and the agent surfaces the call
        instead of running it. That is a complete two-turn loop with Cursor or Claude Code,
        for zero proxy logic.</p>
      </div>
      <div class="card">
        <h3>Honest failures</h3>
        <p>A failed run never returns 200 with empty content and <code>finish_reason: "stop"</code>.
        Mid-stream, it becomes an in-band error frame.</p>
      </div>
      <div class="card">
        <h3>Usage that adds up</h3>
        <p>OpenAI's <code>prompt_tokens</code> includes cached tokens; Anthropic's
        <code>input_tokens</code> excludes them. Converted in one place, so the numbers
        you bill on are right.</p>
      </div>
      <div class="card">
        <h3>Claude Code grade</h3>
        <p><code>?beta=true</code> routing, <code>system</code> arrays preserved per block,
        <code>thinking: adaptive</code> accepted, signed thinking blocks round-tripped —
        never forged.</p>
      </div>
      <div class="card">
        <h3>Two runtimes, one wire</h3>
        <p>AI SDK agents and eve agents behind the same surfaces. The wire layer never
        learns which runtime answered.</p>
      </div>
    </div>
  </section>

  <section class="wrap">
    <h2>Thinking orbs</h2>
    <p class="section-lede">
      A dependency-free custom element that shows what an agent is doing.
      Ships separately as <code>@agent-proxy/orbs</code> — drop it in any page,
      any framework, no build step.
    </p>
    <div class="orb-demo">
      ${orb('idle', 'idle')}
      ${orb('thinking', 'thinking')}
      ${orb('streaming', 'streaming')}
      ${orb('done', 'done')}
    </div>
  </section>
</main>`,
  })
}

// ── build ────────────────────────────────────────────────────────────────────
await rm(OUT, { recursive: true, force: true })
await mkdir(join(OUT, 'docs'), { recursive: true })

marked.setOptions({ gfm: true })
marked.use({ renderer: { code: ({ text, lang }) => codeBlock(text, lang) } })

await writeFile(join(OUT, 'index.html'), landing())

for (const page of PAGES) {
  const markdown = await Bun.file(join(ROOT, page.source)).text()
  const html = retargetLinks(await marked.parse(markdown))
  const file = page.slug === 'index' ? 'index.html' : `${page.slug}.html`
  await writeFile(
    join(OUT, 'docs', file),
    shell({
      title: `${page.title} — agent-proxy`,
      description: `${page.title} documentation for agent-proxy.`,
      body: `<div class="docs">${sidebar(page.slug)}<article class="prose">${html}</article></div>`,
    }),
  )
}

await cp(join(SITE, 'assets'), join(OUT, 'assets'), { recursive: true })

// The orbs element is bundled from source, so the site always ships the version
// in this repo rather than a stale copy.
const bundle = await Bun.build({
  entrypoints: [join(ROOT, 'packages/orbs/src/element.ts')],
  minify: true,
  target: 'browser',
})
const [orbsBundle] = bundle.outputs
if (!bundle.success || orbsBundle === undefined) {
  console.error(bundle.logs)
  process.exit(1)
}
await writeFile(join(OUT, 'assets/orbs.js'), await orbsBundle.text())

// GitHub Pages runs Jekyll by default, which drops files and folders beginning
// with an underscore.
await writeFile(join(OUT, '.nojekyll'), '')

console.log(`✓ built ${PAGES.length + 1} pages to site/dist`)
