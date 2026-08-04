import type { AgentResolver } from '../types';
import type { AgentSource } from './source';
/**
 * Adapts an AI SDK agent — or a factory producing one per request — to the port.
 *
 * Client system/developer blocks are put back at the head of `messages` as system
 * messages, which is the SDK's own lossless representation and preserves the
 * caller's ordering.
 */
export declare const fromAiSdkAgent: (resolver: AgentResolver) => AgentSource;
