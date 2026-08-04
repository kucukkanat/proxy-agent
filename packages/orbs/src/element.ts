import { isOrbState, type OrbState, planOrbs, pulseOf } from './orbs'

const STYLE = `
:host {
  display: inline-block;
  position: relative;
  contain: layout paint style;
  isolation: isolate;
}
.stage { position: relative; width: 100%; height: 100%; }
.orb {
  position: absolute;
  top: 50%;
  left: 50%;
  border-radius: 50%;
  will-change: transform, opacity;
  /* Monochrome by design: the palette is the host's, not ours. Tint via --orb-color. */
  background: radial-gradient(
    circle at 35% 35%,
    var(--orb-color, #fff) 0%,
    color-mix(in oklab, var(--orb-color, #fff) 55%, transparent) 45%,
    transparent 70%
  );
  mix-blend-mode: screen;
}
/* Motion is decoration here — the state is also exposed via aria-label, so
   removing the animation loses nothing but the ambience. */
@media (prefers-reduced-motion: reduce) {
  .orb { animation: none !important; transform: translate(-50%, -50%) !important; }
}
`

/**
 * `<thinking-orbs>` — an ambient indicator of what an agent is doing.
 *
 * A custom element rather than a framework component so it works in plain HTML,
 * in any framework, and in a static site, with no dependency and no build step.
 *
 * ```html
 * <thinking-orbs state="thinking" count="3" size="200"></thinking-orbs>
 * ```
 */
export class ThinkingOrbs extends HTMLElement {
  static readonly observedAttributes = ['state', 'count', 'size', 'speed']

  readonly #root: ShadowRoot
  readonly #stage: HTMLDivElement

  constructor() {
    super()
    this.#root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = STYLE
    this.#stage = document.createElement('div')
    this.#stage.className = 'stage'
    this.#root.append(style, this.#stage)
  }

  connectedCallback(): void {
    // Ambient decoration with a text equivalent — a screen reader gets the
    // state, not a description of moving circles.
    this.setAttribute('role', 'img')
    this.#render()
  }

  attributeChangedCallback(): void {
    if (this.isConnected) this.#render()
  }

  get state(): OrbState {
    const raw = this.getAttribute('state') ?? 'idle'
    return isOrbState(raw) ? raw : 'idle'
  }

  set state(value: OrbState) {
    this.setAttribute('state', value)
  }

  #number(name: string, fallback: number): number {
    const raw = Number(this.getAttribute(name))
    return Number.isFinite(raw) && raw > 0 ? raw : fallback
  }

  #render(): void {
    const size = this.#number('size', 160)
    const state = this.state
    const specs = planOrbs({
      state,
      count: this.#number('count', 3),
      size,
      speed: this.#number('speed', 1),
    })

    this.style.width = `${size}px`
    this.style.height = `${size}px`
    this.setAttribute('aria-label', `Agent ${state}`)

    this.#stage.replaceChildren(
      ...specs.map((spec, index) => {
        const orb = document.createElement('div')
        orb.className = 'orb'
        const diameter = spec.radius * size
        Object.assign(orb.style, {
          width: `${diameter}px`,
          height: `${diameter}px`,
          marginLeft: `${-diameter / 2}px`,
          marginTop: `${-diameter / 2}px`,
          filter: `blur(${spec.blur * size}px)`,
          opacity: String(spec.opacity),
        })

        if (spec.period > 0) {
          const travel = spec.orbit * size
          const pulse = pulseOf(state)
          // Web Animations rather than injected @keyframes: no stylesheet
          // mutation per render, and each orb keeps its own phase offset.
          orb.animate(
            Array.from({ length: 33 }, (_, step) => {
              const t = (step / 32) * Math.PI * 2
              const angle = t + spec.phase
              return {
                transform:
                  `translate(-50%, -50%) ` +
                  `translate(${Math.cos(angle) * travel}px, ${Math.sin(angle) * travel * 0.72}px) ` +
                  `scale(${1 + Math.sin(t * 2) * pulse})`,
              }
            }),
            {
              duration: spec.period * 1000,
              iterations: Number.POSITIVE_INFINITY,
              easing: 'linear',
              delay: -index * 220,
            },
          )
        }
        return orb
      }),
    )
  }
}

/** Idempotent, so importing this module twice is safe. */
export const defineThinkingOrbs = (tag = 'thinking-orbs'): void => {
  if (customElements.get(tag) === undefined) customElements.define(tag, ThinkingOrbs)
}

defineThinkingOrbs()

declare global {
  /**
   * Teaches `document.querySelector('thinking-orbs')` to return the element
   * rather than a bare `Element` — without this, reaching for `.style` or
   * `.state` is a type error at every call site.
   */
  interface HTMLElementTagNameMap {
    'thinking-orbs': ThinkingOrbs
  }
}
