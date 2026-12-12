import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, Check, Loader2, RotateCcw, Square } from 'lucide-react';
import { AGENTS, AgentAvatar, roleForStage } from '@/lib/agents';
import { durationText, lineCount, stopwatch } from '@/lib/format';
import type { Project, RunRecord, StepState } from '@/lib/protocol';
import { resumeRun, stopRun } from '@/lib/run';

/** 运行中的秒表；结束后停在结束时刻。baseMs 是之前几次尝试已经花掉的时间。 */
function useElapsed(startedAt: number, endedAt: number | undefined, baseMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endedAt, startedAt]);
  return Math.max(0, baseMs + (endedAt ?? now) - startedAt);
}

export function AgentCard({ project, run }: { project: Project; run: RunRecord }) {
  const running = run.status === 'running';
  const elapsed = useElapsed(run.startedAt, run.endedAt, run.ranMs ?? 0);
  const activeIndex = run.steps.findIndex((step) => step.status === 'running' || step.status === 'error');
  const activeStep = activeIndex === -1 ? undefined : run.steps[activeIndex];
  const doneCount = run.steps.filter((step) => step.status === 'done').length;
  const role = roleForStage(activeStep?.stage ?? run.steps.at(-1)?.stage ?? 'engineer');
  // 每完成一次运行就存一个版本，所以这是第几个完成的运行，就是第几版
  const versionNumber = project.runs.filter((item) => item.status === 'done').indexOf(run) + 1;

  const statusLine = running
    ? activeStep
      ? `${activeStep.label} · 第 ${activeIndex + 1} / ${run.steps.length} 步`
      : '准备中'
    : run.status === 'done'
      ? '已完成'
      : run.status === 'stopped'
        ? '已停下'
        : '出错了';

  return (
    <article
      className="overflow-hidden rounded-2xl rounded-tl-md border border-neutral-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      data-testid="agent-card"
      data-run-status={run.status}
    >
      <header className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3">
        <AgentAvatar role={role} active={running} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-neutral-900">
            {AGENTS[role].name}
            <span className="ml-2 text-xs font-normal text-neutral-400">{AGENTS[role].title}</span>
          </div>
          <p className="truncate text-xs text-neutral-500" data-testid="agent-status">
            {statusLine}
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-neutral-400">{stopwatch(elapsed)}</span>
        {running && (
          <button
            type="button"
            onClick={() => stopRun(project.id)}
            className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 transition hover:bg-neutral-100 active:scale-95"
          >
            <Square className="size-3 fill-current" />
            停止
          </button>
        )}
      </header>

      <ol className="space-y-1 px-4 py-3">
        {run.steps.map((step, index) => (
          <StepRow key={`${run.id}-${index}`} step={step} />
        ))}
      </ol>

      {running && activeStep?.draft && <StreamingCode draft={activeStep.draft} lines={lineCount(activeStep.draft)} />}

      {run.status === 'stopped' && (
        <Footer>
          <span>已停下，写好的内容都保留着。</span>
          <FooterButton onClick={() => void resumeRun(project.id, run.id)}>继续生成</FooterButton>
        </Footer>
      )}

      {run.status === 'error' && (
        <div
          className="mx-4 mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          role="alert"
          data-testid="run-error"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p>{run.error?.message ?? '出了点问题'}</p>
            {run.error?.code === 'quota_exhausted' ? (
              <p className="mt-1 text-xs text-red-600/80">
                这个站点靠模型的免费额度运行，额度恢复后才能继续生成。已有的项目不受影响。
              </p>
            ) : (
              <button
                type="button"
                onClick={() => void resumeRun(project.id, run.id)}
                className="mt-1.5 text-xs font-medium text-red-700 underline underline-offset-2 hover:text-red-800"
              >
                重试
              </button>
            )}
          </div>
        </div>
      )}

      {run.status === 'done' && (
        <Footer>
          <span className="text-neutral-500">
            写好了 {doneCount} 个文件 · 用时 {durationText(elapsed)}
          </span>
          {versionNumber > 0 && (
            <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[11px] text-brand-700">v{versionNumber}</span>
          )}
        </Footer>
      )}
    </article>
  );
}

function StepRow({ step }: { step: StepState }) {
  const isQa = roleForStage(step.stage) === 'qa';
  return (
    <li className="flex items-center gap-2.5 text-sm" data-step-status={step.status}>
      <StepIcon status={step.status} />
      <span className={`min-w-0 flex-1 truncate ${step.status === 'done' ? 'text-neutral-500' : 'text-neutral-800'}`}>
        {step.label}
      </span>
      {step.status === 'running' && step.draft && (
        <span className="font-mono text-[11px] tabular-nums text-neutral-400">{lineCount(step.draft)} 行</span>
      )}
      {step.status === 'done' && <span className="text-[11px] text-neutral-400">{isQa ? '通过' : '完成'}</span>}
    </li>
  );
}

function StepIcon({ status }: { status: StepState['status'] }) {
  if (status === 'done') {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-brand-100 text-brand-700">
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'running') return <Loader2 className="size-4 animate-spin text-brand-600" />;
  if (status === 'error') return <AlertCircle className="size-4 text-red-500" />;
  return <span className="size-4 rounded-full border border-neutral-300" />;
}

function StreamingCode({ draft, lines }: { draft: string; lines: number }) {
  const tail = draft.trimEnd().split('\n').slice(-5).join('\n');
  return (
    <pre
      data-testid="streaming-code"
      className="mx-4 mb-3 overflow-hidden rounded-lg bg-neutral-950 px-3 py-2 font-mono text-[11px] leading-5 text-neutral-300"
      aria-label={`正在生成，已写 ${lines} 行`}
    >
      <code className="caret-blink">{tail}</code>
    </pre>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-3 border-t border-neutral-100 px-4 py-2.5 text-xs text-neutral-600">{children}</div>;
}

function FooterButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-md bg-brand-600 px-2.5 py-1 font-medium text-white transition hover:bg-brand-700 active:scale-95"
    >
      <RotateCcw className="size-3" />
      {children}
    </button>
  );
}
