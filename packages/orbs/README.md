# @agent-proxy/orbs

`<thinking-orbs>` — an ambient indicator of what an agent is doing.

A dependency-free custom element, so it works in plain HTML, in any framework,
and in a static site, with no build step. Monochrome by default: it inherits your
palette rather than imposing one.

```sh
bun add @agent-proxy/orbs
```

Every example below is a complete file, verified to compile by
`bun run check:docs`.

## In a page

Importing the element registers it. That is the whole setup.

```ts
import '@agent-proxy/orbs/element'

document.body.innerHTML = `
  <thinking-orbs state="thinking" count="3" size="200"></thinking-orbs>
`
```

Or straight from HTML, with no bundler at all:

```html
<script type="module" src="/assets/orbs.js"></script>
<thinking-orbs state="thinking" count="3" size="200"></thinking-orbs>
```

## Driving it from a real stream

The states map onto what an agent turn actually does, so wiring it to a proxy
response is direct:

```ts
import '@agent-proxy/orbs/element'
import type { OrbState } from '@agent-proxy/orbs'

const orbs = document.querySelector('thinking-orbs')
const setState = (state: OrbState): void => orbs?.setAttribute('state', state)

setState('thinking')

const response = await fetch('/v1/chat/completions', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    model: 'coder',
    stream: true,
    messages: [{ role: 'user', content: 'hi' }],
  }),
})

const reader = response.body?.getReader()
const decoder = new TextDecoder()
let sawContent = false

while (reader !== undefined) {
  const { done, value } = await reader.read()
  if (done) break
  const chunk = decoder.decode(value)
  // First token: the agent has stopped deliberating and started answering.
  if (!sawContent && chunk.includes('"content"')) {
    sawContent = true
    setState('streaming')
  }
}

setState(response.ok ? 'done' : 'error')
```

## States

| State | Reads as |
| --- | --- |
| `idle` | Slow drift. Nothing is happening. |
| `thinking` | Tight and quick — energy with nowhere to go yet. |
| `streaming` | Opens up and slows down; output is flowing. |
| `done` | Collapses inward and dims. |
| `error` | Stops orbiting entirely. Motion implies progress, and a failed turn is not progressing. |

## Attributes

| Attribute | Default | Purpose |
| --- | --- | --- |
| `state` | `idle` | One of the states above. An unrecognised value falls back to `idle` rather than throwing. |
| `count` | `3` | Number of orbs, clamped to 1–8. |
| `size` | `160` | Edge length in CSS pixels. |
| `speed` | `1` | Multiplier on every duration. `2` is twice as fast. |

## Styling

One custom property, because the component is deliberately monochrome:

```ts
import '@agent-proxy/orbs/element'

const orbs = document.querySelector('thinking-orbs')
orbs?.setAttribute('state', 'streaming')
// Tint without touching the component's internals.
orbs?.style.setProperty('--orb-color', '#7dd3fc')
```

## Layout, without the element

The geometry is exported separately, so you can render orbs with canvas, SVG, or
a framework of your choice and keep the same motion design:

```ts
import { planOrbs, pulseOf } from '@agent-proxy/orbs'

const orbs = planOrbs({ state: 'thinking', count: 4, size: 200 })

for (const orb of orbs) {
  console.log(orb.radius, orb.orbit, orb.period, orb.phase)
}
console.log(pulseOf('thinking')) // scale amplitude
```

Phases are spaced by the golden angle rather than evenly around the circle. Even
spacing makes 2 or 4 orbs pulse in lockstep, which reads as a machine rather than
as thought.

## Accessibility

The element sets `role="img"` and an `aria-label` describing the state, so a
screen reader gets "Agent thinking" rather than a description of moving circles.
Under `prefers-reduced-motion: reduce` the animation is dropped entirely and the
orbs render static — the label still carries the meaning.
