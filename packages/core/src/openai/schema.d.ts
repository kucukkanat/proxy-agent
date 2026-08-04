import { z } from 'zod';
declare const toolCall: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodOptional<z.ZodLiteral<"function">>;
    function: z.ZodObject<{
        name: z.ZodString;
        arguments: z.ZodString;
    }, z.core.$loose>;
}, z.core.$loose>;
declare const message: z.ZodObject<{
    role: z.ZodString;
    content: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodLiteral<"image_url">;
        image_url: z.ZodObject<{
            url: z.ZodString;
            detail: z.ZodOptional<z.ZodString>;
        }, z.core.$loose>;
    }, z.core.$loose>, z.ZodObject<{
        type: z.ZodString;
    }, z.core.$loose>]>>, z.ZodNull]>>;
    name: z.ZodOptional<z.ZodString>;
    tool_calls: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        type: z.ZodOptional<z.ZodLiteral<"function">>;
        function: z.ZodObject<{
            name: z.ZodString;
            arguments: z.ZodString;
        }, z.core.$loose>;
    }, z.core.$loose>>>;
    tool_call_id: z.ZodOptional<z.ZodString>;
}, z.core.$loose>;
export declare const chatCompletionRequestSchema: z.ZodObject<{
    model: z.ZodString;
    messages: z.ZodArray<z.ZodObject<{
        role: z.ZodString;
        content: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
            type: z.ZodLiteral<"text">;
            text: z.ZodString;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodLiteral<"image_url">;
            image_url: z.ZodObject<{
                url: z.ZodString;
                detail: z.ZodOptional<z.ZodString>;
            }, z.core.$loose>;
        }, z.core.$loose>, z.ZodObject<{
            type: z.ZodString;
        }, z.core.$loose>]>>, z.ZodNull]>>;
        name: z.ZodOptional<z.ZodString>;
        tool_calls: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            type: z.ZodOptional<z.ZodLiteral<"function">>;
            function: z.ZodObject<{
                name: z.ZodString;
                arguments: z.ZodString;
            }, z.core.$loose>;
        }, z.core.$loose>>>;
        tool_call_id: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>>;
    stream: z.ZodOptional<z.ZodBoolean>;
    stream_options: z.ZodOptional<z.ZodObject<{
        include_usage: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$loose>>;
    tools: z.ZodOptional<z.ZodArray<z.ZodObject<{
        type: z.ZodOptional<z.ZodLiteral<"function">>;
        function: z.ZodObject<{
            name: z.ZodString;
            description: z.ZodOptional<z.ZodString>;
            parameters: z.ZodOptional<z.ZodUnknown>;
        }, z.core.$loose>;
    }, z.core.$loose>>>;
    tool_choice: z.ZodOptional<z.ZodUnknown>;
    max_tokens: z.ZodOptional<z.ZodNumber>;
    max_completion_tokens: z.ZodOptional<z.ZodNumber>;
    temperature: z.ZodOptional<z.ZodNumber>;
    top_p: z.ZodOptional<z.ZodNumber>;
    stop: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    n: z.ZodOptional<z.ZodNumber>;
    user: z.ZodOptional<z.ZodString>;
}, z.core.$loose>;
export type ChatCompletionRequest = z.infer<typeof chatCompletionRequestSchema>;
export type ChatMessage = z.infer<typeof message>;
export type ChatToolCall = z.infer<typeof toolCall>;
export {};
