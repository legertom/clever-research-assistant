import { Chat } from "@/app/components/Chat";
import { DocViewer } from "@/app/components/DocViewer";

export default function Home() {
  return (
    <main className="flex h-screen w-full overflow-hidden bg-zinc-50 dark:bg-zinc-950">
      {/* Left pane — chat (40%) */}
      <section className="flex h-full w-[40%] min-w-[360px] flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <Chat />
      </section>

      {/* Right pane — doc viewer (60%) */}
      <section className="flex h-full flex-1 flex-col bg-white dark:bg-zinc-900">
        <DocViewer />
      </section>
    </main>
  );
}
