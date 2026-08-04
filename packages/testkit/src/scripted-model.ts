import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import {
  type RecordedCall,
  type ScriptedModelOptions,
  type ScriptedPart,
  type ScriptedStep,
  type ScriptedUsage,
  splitInto,
} from './script'

/**
 * A real `LanguageModelV4` that replays a script.
 *
 * This is what lets the whole suite obey the no-mocking rule: tests drive a real
 * `ToolLoopAgent` over a real provider implementation, so the agent's own loop,
 * step accounting, and stream assembly all execute for real — only the network
 * is replaced by a deterministic script.
 */
export interface ScriptedModel extends LanguageModelV4 {
  /** Every call the agent made, in order. Assert on this to check what reached the model. */
  readonly calls: readonly RecordedCall[]
}

const usageOf = (usage: ScriptedUsage | undefined): LanguageModelV4Usage => ({
  inputTokens: {
    total: usage?.inputTokens,
    noCache: usage?.inputTokens,
    cacheRead: usage?.cacheReadTokens,
    cacheWrite: usage?.cacheWriteTokens,
  },
  outputTokens: {
    total: usage?.outputTokens,
    text: usage?.outputTokens,
    reasoning: usage?.reasoningTokens,
  },
})

const finishReasonOf = (step: ScriptedStep): LanguageModelV4FinishReason => {
  const unified =
    step.finishReason ?? (step.parts.some((p) => p.type === 'tool-call') ? 'tool-calls' : 'stop')
  return { unified, raw: undefined }
}

const toolInputFragments = (
  part: Extract<ScriptedPart, { type: 'tool-call' }>,
): readonly string[] => {
  const serialized = JSON.stringify(part.input)
  if (part.chunks === undefined) return [serialized]
  if (typeof part.chunks === 'number') return splitInto(serialized, part.chunks)
  return part.chunks
}

/**
 * Rejects a malformed script when it is written, not when it streams. An error
 * raised inside `ReadableStream.start()` surfaces as an unrelated read failure
 * several layers away; raising it here points at the offending line.
 */
const validateScript = (steps: readonly ScriptedStep[]): void => {
  for (const [stepIndex, step] of steps.entries()) {
    for (const part of step.parts) {
      if (part.type !== 'tool-call' || !Array.isArray(part.chunks)) continue
      const serialized = JSON.stringify(part.input)
      const joined = part.chunks.join('')
      if (joined !== serialized) {
        throw new Error(
          `scriptedModel: step ${stepIndex} tool-call "${part.toolName}" fragments concatenate to ${joined}, expected ${serialized}`,
        )
      }
    }
  }
}

/** Emits the stream parts for one scripted part. `index` scopes the part ids. */
function* partsOf(part: ScriptedPart, index: number): Generator<LanguageModelV4StreamPart> {
  switch (part.type) {
    case 'text': {
      const id = `text-${index}`
      yield { type: 'text-start', id }
      for (const delta of splitInto(part.text, part.chunks ?? 1)) {
        yield { type: 'text-delta', id, delta }
      }
      yield { type: 'text-end', id }
      return
    }
    case 'reasoning': {
      const id = `reasoning-${index}`
      yield { type: 'reasoning-start', id }
      for (const delta of splitInto(part.text, part.chunks ?? 1)) {
        yield { type: 'reasoning-delta', id, delta }
      }
      if (part.signature !== undefined) {
        // Anthropic surfaces signatures exactly this way: a zero-length delta
        // carrying the signature in provider metadata.
        yield {
          type: 'reasoning-delta',
          id,
          delta: '',
          providerMetadata: { anthropic: { signature: part.signature } },
        }
      }
      yield { type: 'reasoning-end', id }
      return
    }
    case 'tool-call': {
      const id = part.toolCallId
      yield { type: 'tool-input-start', id, toolName: part.toolName }
      for (const delta of toolInputFragments(part)) {
        yield { type: 'tool-input-delta', id, delta }
      }
      yield { type: 'tool-input-end', id }
      yield {
        type: 'tool-call',
        toolCallId: id,
        toolName: part.toolName,
        input: JSON.stringify(part.input),
      }
      return
    }
    case 'error': {
      yield { type: 'error', error: part.error }
      return
    }
  }
}

export function scriptedModel(options: ScriptedModelOptions): ScriptedModel {
  validateScript(options.steps)
  const calls: RecordedCall[] = []
  let cursor = 0

  const nextStep = (call: LanguageModelV4CallOptions): ScriptedStep => {
    calls.push(call)
    const step = options.steps[cursor]
    if (step === undefined) {
      // Fail loud rather than repeating the last step: a silently looping model
      // turns "the agent stepped more times than expected" into a hang.
      throw new Error(
        `scriptedModel: exhausted after ${options.steps.length} step(s); the agent asked for step ${cursor + 1}`,
      )
    }
    cursor += 1
    return step
  }

  const pause =
    options.delayMs === undefined
      ? undefined
      : (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  return {
    specificationVersion: 'v4',
    provider: options.provider ?? 'agent-proxy-testkit',
    modelId: options.modelId ?? 'scripted',
    supportedUrls: {},

    async doStream(call) {
      const step = nextStep(call)
      const delayMs = options.delayMs
      return {
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          async start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] })
            for (const [index, part] of step.parts.entries()) {
              for (const streamPart of partsOf(part, index)) {
                if (pause !== undefined && delayMs !== undefined) await pause(delayMs)
                controller.enqueue(streamPart)
              }
            }
            controller.enqueue({
              type: 'finish',
              usage: usageOf(step.usage),
              finishReason: finishReasonOf(step),
            })
            controller.close()
          },
        }),
      }
    },

    async doGenerate(call) {
      // Folded from the same script the stream uses, so the two can never disagree.
      const step = nextStep(call)
      const content: LanguageModelV4Content[] = []
      for (const part of step.parts) {
        switch (part.type) {
          case 'text':
            content.push({ type: 'text', text: part.text })
            break
          case 'reasoning':
            content.push({ type: 'reasoning', text: part.text })
            break
          case 'tool-call':
            content.push({
              type: 'tool-call',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              input: JSON.stringify(part.input),
            })
            break
          case 'error':
            throw part.error
        }
      }
      return {
        content,
        finishReason: finishReasonOf(step),
        usage: usageOf(step.usage),
        warnings: [],
      }
    },

    get calls() {
      return calls
    },
  }
}
