import type { LanguageModelV4 } from '@ai-sdk/provider';
import { type RecordedCall, type ScriptedModelOptions } from './script';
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
    readonly calls: readonly RecordedCall[];
}
export declare function scriptedModel(options: ScriptedModelOptions): ScriptedModel;
