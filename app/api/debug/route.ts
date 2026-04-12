import { generateText } from "ai";

export async function GET() {
  const envCheck = {
    AI_GATEWAY_API_KEY: !!process.env.AI_GATEWAY_API_KEY,
    DATABASE_URL: !!process.env.DATABASE_URL,
  };

  try {
    const { text } = await generateText({
      model: "anthropic/claude-sonnet-4.5",
      prompt: "Say hello in exactly 3 words.",
      maxTokens: 20,
    });
    return Response.json({ envCheck, model: "ok", text });
  } catch (error: unknown) {
    const err = error as Error & { cause?: unknown; data?: unknown };
    return Response.json(
      {
        envCheck,
        model: "error",
        name: err.name,
        message: err.message,
        cause: err.cause,
        data: err.data,
      },
      { status: 500 },
    );
  }
}
