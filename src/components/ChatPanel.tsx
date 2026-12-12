import { useEffect, useRef } from 'react';
import { Composer } from './Composer';
import { Logo } from './Sidebar';
import { RunTimeline } from './RunTimeline';
import { EXAMPLE_PROMPTS } from '@/lib/protocol';
import { startRun } from '@/lib/run';
import { useSprout } from '@/lib/store/sprout';

export function ChatPanel() {
  const project = useSprout((state) => (state.activeId ? state.projects.find((item) => item.id === state.activeId) : undefined));
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  // 内容变高时（流式输出），只要用户还停在底部就跟着滚到底
  useEffect(() => {
    const scroller = scrollRef.current;
    const content = scroller?.firstElementChild;
    if (!scroller || !content) return;
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [project?.id]);

  if (!project) return <Welcome />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-4 px-4 py-5">
          {project.runs.length === 0 && <ProjectStart />}
          {project.runs.map((run, index) => (
            <div key={run.id} className="flex flex-col gap-3">
              <UserBubble text={run.userMessage} />
              <RunTimeline project={project} run={run} latest={index === project.runs.length - 1} />
            </div>
          ))}
        </div>
      </div>
      <Composer />
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2 text-[15px] leading-6 whitespace-pre-wrap break-words text-white">
        {text}
      </p>
    </div>
  );
}

function PromptGrid({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'w-full max-w-4xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
      {EXAMPLE_PROMPTS.map((item) => (
        <button
          key={item.title}
          type="button"
          onClick={() => void startRun(item.prompt)}
          className={`group rounded-xl border border-neutral-200 bg-white text-left transition hover:-translate-y-px hover:border-brand-300 hover:shadow-sm active:translate-y-0 ${
            compact ? 'px-3 py-2.5' : 'px-3.5 py-3'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-medium text-neutral-800">
            <span className="size-1.5 rounded-full bg-brand-500 transition group-hover:scale-150" />
            {item.title}
          </div>
          <p className={`mt-1 text-xs leading-5 text-neutral-500 ${compact ? 'line-clamp-2' : ''}`}>{item.prompt}</p>
        </button>
      ))}
    </div>
  );
}

/** 还没有项目时的首屏：一句话说明 + 能直接点的示例 + 输入框 */
function Welcome() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-1 flex-col items-center justify-center gap-9 px-6 py-10">
        <div className="max-w-xl space-y-3 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-brand-100">
            <Logo size={30} />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">一句话，长出一个应用</h1>
          <p className="text-sm leading-6 text-neutral-500">
            写下你的想法，一支 AI 团队接着开工：领队拆需求，产品经理写需求卡，
            <br />
            设计师出设计板，工程师写代码。应用在右边直接跑起来，不满意接着改。
          </p>
        </div>
        <PromptGrid />
      </div>
      <Composer />
    </div>
  );
}

/** 已有项目但还没有对话 */
function ProjectStart() {
  return (
    <div className="space-y-4 py-2">
      <div className="space-y-1.5 text-center">
        <h2 className="text-lg font-semibold text-neutral-900">想做一个什么应用？</h2>
        <p className="text-sm text-neutral-500">挑一个试试，或者自己写一句。</p>
      </div>
      <PromptGrid compact />
    </div>
  );
}
