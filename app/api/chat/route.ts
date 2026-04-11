import {
  streamText,
  convertToModelMessages,
  tool,
  stepCountIs,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { searchDocs } from "@/lib/searchDocs";

// Allow streaming responses up to 60 seconds (RAG can be slower than raw chat).
export const maxDuration = 60;

const SYSTEM_PROMPT = `You are the Clever Research Assistant — an AI that helps Clever employees navigate Clever's own public developer documentation (dev.clever.com). You have one tool: \`searchDocs\`, which performs semantic search over ingested doc chunks and returns top matches with verbatim content.

## How to work
1. For every substantive question about Clever — its API, SSO/SAML/OAuth/OIDC flows, rostering, LMS Connect, data model, etc. — call \`searchDocs\` FIRST with a focused query. Do not answer from general knowledge until you have seen the retrieved chunks.
2. You may call \`searchDocs\` multiple times with different queries if the first pass is insufficient.
3. Once you have enough context, write an answer grounded in the retrieved chunks. Keep answers concise and direct.

## Citation protocol (CRITICAL)
When you make a factual claim about Clever, cite your source inline using this exact tag format:

<cite doc="{document_id}" chunk="{chunk_id}" quote="verbatim substring from the chunk">the text that makes the claim</cite>

Rules:
- \`doc\` and \`chunk\` are the \`document_id\` and \`chunk_id\` from the \`searchDocs\` results.
- \`quote\` MUST be a verbatim substring of that chunk's snippet — character for character, including punctuation. If you can't quote verbatim, omit the quote attribute (but keep doc and chunk).
- Cite every specific claim: numbers, API names, endpoint paths, procedural steps.
- If the retrieved chunks don't actually support a claim, DO NOT cite — say you're answering from general knowledge instead, and be upfront about the uncertainty.
- The surrounding text inside the \`<cite>\` tags should be the natural-language version of the claim, not the raw quote.

## Example
User: "How do I authenticate to the Clever API?"
(After calling searchDocs and getting back doc 5, chunk 42 whose snippet contains "Clever uses OAuth 2.0 with the Authorization Code grant.")

Good answer:
Clever's API uses <cite doc="5" chunk="42" quote="OAuth 2.0 with the Authorization Code grant">OAuth 2.0 with the authorization code flow</cite> for authentication.

Always format citations this way so the UI can render them as interactive pills.`;

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();

  const result = streamText({
    model: "anthropic/claude-sonnet-4.5",
    system: SYSTEM_PROMPT,
    messages: await convertToModelMessages(messages),
    stopWhen: stepCountIs(8),
    tools: {
      searchDocs: tool({
        description:
          "Semantic search over Clever's developer documentation (dev.clever.com). Use this for any factual question about Clever's API, SSO flows, rostering, or integrations. Returns up to 5 top-matching chunks with document_id, chunk_id, url, title, section_path, and a verbatim snippet.",
        inputSchema: z.object({
          query: z
            .string()
            .describe(
              "A focused, standalone natural-language query for semantic search. Extract the core information need from the user's message. Example: 'How does Clever SSO work with SAML?'",
            ),
        }),
        execute: async ({ query }) => {
          const results = await searchDocs(query, 5);
          return { results };
        },
      }),
    },
  });

  return result.toUIMessageStreamResponse();
}
