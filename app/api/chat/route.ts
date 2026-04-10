import {
  streamText,
  convertToModelMessages,
  tool,
  stepCountIs,
  type UIMessage,
} from 'ai';
import { z } from 'zod';

// Allow streaming responses up to 30 seconds.
export const maxDuration = 30;

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();

  const result = streamText({
    // Plain string → routed via Vercel AI Gateway using AI_GATEWAY_API_KEY.
    model: 'anthropic/claude-sonnet-4.5',
    system:
      'You are the Clever Research Assistant — a helpful AI that answers ' +
      'questions about Clever (the K-12 edtech SSO and rostering platform). ' +
      'For now you have no retrieval tools, so answer from general knowledge ' +
      'and be upfront when you are unsure. In a later step we will give you a ' +
      'real document-search tool.',
    messages: await convertToModelMessages(messages),
    // Allow the model to take up to 5 steps (tool call → result → tool call → …).
    // Without this, it would stop after the first tool call and never summarize.
    stopWhen: stepCountIs(5),
    tools: {
      // A dummy tool so we can see tool-call parts stream into the UI.
      // We'll replace this with `searchDocs` in a later step.
      getTime: tool({
        description:
          'Get the current server time in ISO 8601 format. Use this only if the user asks what time it is.',
        inputSchema: z.object({}),
        execute: async () => ({ now: new Date().toISOString() }),
      }),
    },
  });

  return result.toUIMessageStreamResponse();
}
