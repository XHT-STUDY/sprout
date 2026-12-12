import { useEffect, useRef } from 'react';
import { Composer } from './Composer';
import { Logo } from './Sidebar';
import { RunTimeline } from './RunTimeline';
import { AGENTS, AgentAvatar, type RoleId } from '@/lib/agents';
import { EXAMPLE_PROMPTS } from '@/lib/protocol';
import { startRun } from '@/lib/run';
import { useSprout } from '@/lib/store/sprout';

/** 团队出场的顺序，也是他们在时间线里干活的顺序 */
const TEAM: RoleId[] = ['lead', 'pm', 'design', 'engineer', 'qa'];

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

/** 还没有项目时的首屏：一句话说明、团队里都有谁、几个能直接点的例子、输入框 */
function Welcome() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-9 px-6 py-10">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-100">
              <Logo size={26} />
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">一句话，长出一个应用</h1>
          </div>
          <p className="max-w-xl text-sm leading-6 text-neutral-600">
            写下你想做的应用，一支五人的 AI 团队接着开工：先把需求和设计想清楚，再写代码，最后自己跑一遍检查。
            做好的应用能直接用，存在你这台设备的浏览器里。
          </p>
        </div>

        <ol className="grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="团队里都有谁">
          {TEAM.map((role) => (
            <li key={role} className="flex items-center gap-2.5">
              <AgentAvatar role={role} size={30} />
              <span className="min-w-0">
                <span className="block text-sm leading-5 font-medium text-neutral-800">{AGENTS[role].name}</span>
                <span className="block text-xs leading-5 text-neutral-500">{AGENTS[role].title}</span>
              </span>
            </li>
          ))}
        </ol>

        <ExampleList />
      </div>
      <Composer wide />
    </div>
  );
}

/** 几个现成的例子：一行一个，点一下就开始做 */
function ExampleList({ compact = false }: { compact?: boolean }) {
  return (
    <div>
      <h2 className="text-xs font-medium text-neutral-500">{compact ? '挑一个试试，或者自己写一句' : '不知道做什么？挑一个试试'}</h2>
      <ul className={`mt-1 ${compact ? '' : 'grid gap-x-2 sm:grid-cols-2'}`}>
        {EXAMPLE_PROMPTS.map((item) => (
          <li key={item.title}>
            <button
              type="button"
              onClick={() => void startRun(item.prompt)}
              className="group flex w-full items-baseline gap-2 rounded-lg px-3 py-2 text-left transition hover:bg-white hover:shadow-[0_1px_2px_rgba(0,0,0,0.06)] active:scale-[0.99]"
            >
              <span className="size-1.5 shrink-0 self-center rounded-full bg-brand-500 transition-transform duration-200 group-hover:scale-150" />
              <span className="shrink-0 text-sm font-medium text-neutral-800">{item.title}</span>
              <span className="min-w-0 text-xs leading-5 text-neutral-500">{item.hint}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 已有项目但还没有对话 */
function ProjectStart() {
  return (
    <div className="space-y-3 py-2">
      <h2 className="text-base font-semibold text-neutral-900">想做一个什么应用？</h2>
      <ExampleList compact />
    </div>
  );
}
