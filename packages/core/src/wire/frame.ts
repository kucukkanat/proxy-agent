/**
 * One SSE frame.
 *
 * OpenAI's Chat Completions stream is bare `data:` frames with NO `event:` line
 * and a mandatory `data: [DONE]` terminator. Anthropic's is two-line
 * `event: <name>` + `data: {...}` with NO terminator, ending at `message_stop`.
 * Modelling the event name as optional lets one writer serve both.
 */
export interface WireFrame {
  readonly event?: string
  readonly data: string
}

export const frameOf = (data: unknown, event?: string): WireFrame =>
  event === undefined ? { data: JSON.stringify(data) } : { event, data: JSON.stringify(data) }

/** The literal OpenAI terminator. Anthropic has none — do not send it there. */
export const DONE: WireFrame = { data: '[DONE]' }

export const encodeFrame = (frame: WireFrame): string =>
  frame.event === undefined
    ? `data: ${frame.data}\n\n`
    : `event: ${frame.event}\ndata: ${frame.data}\n\n`

export const SSE_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache, no-transform',
  connection: 'keep-alive',
  // Defeats nginx response buffering, which otherwise holds the whole stream.
  'x-accel-buffering': 'no',
}

export interface StreamOptions {
  /** Emitted when the source goes quiet, to keep proxies and Bun's idleTimeout at bay. */
  readonly heartbeat: WireFrame
  readonly heartbeatMs: number
  readonly signal: AbortSignal
}

/**
 * Pumps frames into a `ReadableStream`, interleaving heartbeats during silence.
 *
 * The `finished` flag guards everything that outlives the pump — the heartbeat
 * interval and `cancel()`. It exists because **Deno fires `request.signal`'s
 * abort on successful completion** unless run with `--unstable-no-legacy-abort`,
 * and srvx's Node adapter had the identical bug; anything that treated a late
 * abort as a disconnect would misfire on every healthy response. Note it is
 * deliberately NOT part of the break condition: mid-pump, an aborted signal
 * always means the client is gone.
 */
export const toEventStream = (
  frames: AsyncIterable<WireFrame>,
  options: StreamOptions,
): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder()
  let finished = false

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const beat = setInterval(() => {
        if (finished) return
        controller.enqueue(encoder.encode(encodeFrame(options.heartbeat)))
      }, options.heartbeatMs)

      try {
        for await (const frame of frames) {
          if (options.signal.aborted) break
          controller.enqueue(encoder.encode(encodeFrame(frame)))
        }
      } finally {
        finished = true
        clearInterval(beat)
        controller.close()
      }
    },
    cancel() {
      finished = true
    },
  })
}
