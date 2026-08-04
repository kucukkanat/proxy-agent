import { z } from 'zod';
declare const contentBlock: z.ZodUnion<readonly [z.ZodObject<{
    type: z.ZodLiteral<"text">;
    text: z.ZodString;
    cache_control: z.ZodOptional<z.ZodObject<{
        type: z.ZodString;
    }, z.core.$loose>>;
}, z.core.$loose>, z.ZodObject<{
    type: z.ZodLiteral<"image">;
    source: z.ZodObject<{
        type: z.ZodString;
        media_type: z.ZodOptional<z.ZodString>;
        data: z.ZodOptional<z.ZodString>;
        url: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>;
}, z.core.$loose>, z.ZodObject<{
    type: z.ZodLiteral<"tool_use">;
    id: z.ZodString;
    name: z.ZodString;
    input: z.ZodUnknown;
}, z.core.$loose>, z.ZodObject<{
    type: z.ZodLiteral<"tool_result">;
    tool_use_id: z.ZodString;
    content: z.ZodOptional<z.ZodUnknown>;
    is_error: z.ZodOptional<z.ZodBoolean>;
}, z.core.$loose>, z.ZodObject<{
    type: z.ZodLiteral<"thinking">;
    thinking: z.ZodString;
    signature: z.ZodOptional<z.ZodString>;
}, z.core.$loose>, z.ZodObject<{
    type: z.ZodString;
}, z.core.$loose>]>;
/**
 * Per-block schemas, re-exported so ingest can narrow a parsed block by trying
 * each in turn.
 *
 * The union above cannot discriminate on `type` in TypeScript, because its
 * `anyBlock` fallback types `type` as `string` rather than a literal — the price
 * of accepting block kinds we do not model. Re-parsing gives real narrowing
 * without index access or casts.
 */
export declare const blockSchemas: {
    readonly text: z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
        cache_control: z.ZodOptional<z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>>;
    }, z.core.$loose>;
    readonly image: z.ZodObject<{
        type: z.ZodLiteral<"image">;
        source: z.ZodObject<{
            type: z.ZodString;
            media_type: z.ZodOptional<z.ZodString>;
            data: z.ZodOptional<z.ZodString>;
            url: z.ZodOptional<z.ZodString>;
        }, z.core.$loose>;
    }, z.core.$loose>;
    readonly toolUse: z.ZodObject<{
        type: z.ZodLiteral<"tool_use">;
        id: z.ZodString;
        name: z.ZodString;
        input: z.ZodUnknown;
    }, z.core.$loose>;
    readonly toolResult: z.ZodObject<{
        type: z.ZodLiteral<"tool_result">;
        tool_use_id: z.ZodString;
        content: z.ZodOptional<z.ZodUnknown>;
        is_error: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$loose>;
    readonly thinking: z.ZodObject<{
        type: z.ZodLiteral<"thinking">;
        thinking: z.ZodString;
        signature: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>;
};
declare const message: z.ZodObject<{
    role: z.ZodString;
    content: z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
        cache_control: z.ZodOptional<z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>>;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodLiteral<"image">;
        source: z.ZodObject<{
            type: z.ZodString;
            media_type: z.ZodOptional<z.ZodString>;
            data: z.ZodOptional<z.ZodString>;
            url: z.ZodOptional<z.ZodString>;
        }, z.core.$loose>;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodLiteral<"tool_use">;
        id: z.ZodString;
        name: z.ZodString;
        input: z.ZodUnknown;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodLiteral<"tool_result">;
        tool_use_id: z.ZodString;
        content: z.ZodOptional<z.ZodUnknown>;
        is_error: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodLiteral<"thinking">;
        thinking: z.ZodString;
        signature: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodString;
    }, z.core.$loose>]>>]>;
}, z.core.$loose>;
export declare const messagesRequestSchema: z.ZodObject<{
    model: z.ZodString;
    messages: z.ZodArray<z.ZodObject<{
        role: z.ZodString;
        content: z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
            type: z.ZodLiteral<"text">;
            text: z.ZodString;
            cache_control: z.ZodOptional<z.ZodObject<{
                type: z.ZodString;
            }, z.core.$loose>>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"image">;
            source: z.ZodObject<{
                type: z.ZodString;
                media_type: z.ZodOptional<z.ZodString>;
                data: z.ZodOptional<z.ZodString>;
                url: z.ZodOptional<z.ZodString>;
            }, z.core.$loose>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"tool_use">;
            id: z.ZodString;
            name: z.ZodString;
            input: z.ZodUnknown;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"tool_result">;
            tool_use_id: z.ZodString;
            content: z.ZodOptional<z.ZodUnknown>;
            is_error: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"thinking">;
            thinking: z.ZodString;
            signature: z.ZodOptional<z.ZodString>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>]>>]>;
    }, z.core.$loose>>;
    max_tokens: z.ZodOptional<z.ZodNumber>;
    system: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
        cache_control: z.ZodOptional<z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>>;
    }, z.core.$loose>>]>>;
    stream: z.ZodOptional<z.ZodBoolean>;
    tools: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        input_schema: z.ZodOptional<z.ZodUnknown>;
    }, z.core.$loose>>>;
    tool_choice: z.ZodOptional<z.ZodUnknown>;
    temperature: z.ZodOptional<z.ZodNumber>;
    top_p: z.ZodOptional<z.ZodNumber>;
    top_k: z.ZodOptional<z.ZodNumber>;
    stop_sequences: z.ZodOptional<z.ZodArray<z.ZodString>>;
    thinking: z.ZodOptional<z.ZodUnknown>;
    metadata: z.ZodOptional<z.ZodObject<{
        user_id: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>>;
}, z.core.$loose>;
/** `count_tokens` accepts neither `max_tokens` nor `stream`. */
export declare const countTokensRequestSchema: z.ZodObject<{
    model: z.ZodString;
    messages: z.ZodArray<z.ZodObject<{
        role: z.ZodString;
        content: z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
            type: z.ZodLiteral<"text">;
            text: z.ZodString;
            cache_control: z.ZodOptional<z.ZodObject<{
                type: z.ZodString;
            }, z.core.$loose>>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"image">;
            source: z.ZodObject<{
                type: z.ZodString;
                media_type: z.ZodOptional<z.ZodString>;
                data: z.ZodOptional<z.ZodString>;
                url: z.ZodOptional<z.ZodString>;
            }, z.core.$loose>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"tool_use">;
            id: z.ZodString;
            name: z.ZodString;
            input: z.ZodUnknown;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"tool_result">;
            tool_use_id: z.ZodString;
            content: z.ZodOptional<z.ZodUnknown>;
            is_error: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"thinking">;
            thinking: z.ZodString;
            signature: z.ZodOptional<z.ZodString>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>]>>]>;
    }, z.core.$loose>>;
    system: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
        cache_control: z.ZodOptional<z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>>;
    }, z.core.$loose>>]>>;
    tools: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        input_schema: z.ZodOptional<z.ZodUnknown>;
    }, z.core.$loose>>>;
    tool_choice: z.ZodOptional<z.ZodUnknown>;
    temperature: z.ZodOptional<z.ZodNumber>;
    top_p: z.ZodOptional<z.ZodNumber>;
    top_k: z.ZodOptional<z.ZodNumber>;
    stop_sequences: z.ZodOptional<z.ZodArray<z.ZodString>>;
    thinking: z.ZodOptional<z.ZodUnknown>;
    metadata: z.ZodOptional<z.ZodObject<{
        user_id: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>>;
}, z.core.$loose>;
export type MessagesRequest = z.infer<typeof messagesRequestSchema>;
export type AnthropicMessage = z.infer<typeof message>;
export type AnthropicContentBlock = z.infer<typeof contentBlock>;
export {};
