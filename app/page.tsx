'use client';

import { useChat } from '@ai-sdk/react';
import { useState } from 'react';

export default function Chat() {
  const [input, setInput] = useState('');
  const { messages, sendMessage, status } = useChat();

  const isBusy = status === 'submitted' || status === 'streaming';

  return (
    <div className="mx-auto flex h-screen w-full max-w-2xl flex-col px-4">
      <header className="border-b border-zinc-200 py-6 dark:border-zinc-800">
        <h1 className="text-xl font-semibold tracking-tight">
          Clever Research Assistant
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Phase 1 — streaming chat with a dummy <code>getTime</code> tool.
        </p>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto py-6">
        {messages.length === 0 && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Ask me anything. Try &ldquo;what time is it?&rdquo; to see a tool
            call.
          </p>
        )}

        {messages.map((message) => (
          <div key={message.id} className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              {message.role === 'user' ? 'You' : 'Assistant'}
            </div>
            {message.parts.map((part, i) => {
              const key = `${message.id}-${i}`;
              switch (part.type) {
                case 'text':
                  return (
                    <div key={key} className="whitespace-pre-wrap text-sm">
                      {part.text}
                    </div>
                  );
                case 'tool-getTime':
                  return (
                    <pre
                      key={key}
                      className="overflow-x-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      {JSON.stringify(part, null, 2)}
                    </pre>
                  );
                default:
                  return null;
              }
            })}
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim() || isBusy) return;
          sendMessage({ text: input });
          setInput('');
        }}
        className="border-t border-zinc-200 py-4 dark:border-zinc-800"
      >
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about Clever…"
            disabled={isBusy}
            className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm shadow-sm outline-none placeholder:text-zinc-400 focus:border-zinc-500 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900"
          >
            {isBusy ? '…' : 'Send'}
          </button>
        </div>
      </form>
    </div>
  );
}
