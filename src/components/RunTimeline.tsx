import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronRight, Loader2, RotateCcw, Square, X } from 'lucide-react';
import { AGENTS, AgentAvatar, roleForStage, type RoleId } from '@/lib/agents';
import { durationText, lineCount, stopwatch } from '@/lib/format';
import type { Project, QaReport, RunRecord, StepState } from '@/lib/protocol';
import { resumeRun, stopRun } from '@/lib/run';
import { BriefCard, DesignCard, PrdCard, QaList } from './artifacts';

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

/** 时间线上的一块：相邻的同一个人做的几步（工程师写三个文件算一块） */
interface Block {
  role: RoleId;
  steps: StepState[];
}

function blocksOf(steps: StepState[]): Block[] {
  const blocks: Block[] = [];
  for (const step of steps) {
    const role = roleForStage(step.stage);
    const last = blocks.at(-1);
    if (last && last.role === role) last.steps.push(step);
    else blocks.push({ role, steps: [step] });
  }
  return blocks;
}

/** 一次运行在对话里的样子：一支团队依次开工，每个人留下自己的产物。 */
export function RunTimeline({ project, run, latest }: { project: Project; run: RunRecord; latest: boolean }) {
  const running = run.status === 'running';
  const elapsed = useElapsed(run.startedAt, run.endedAt, run.ranMs ?? 0);
  const blocks = useMemo(() => blocksOf(run.steps), [run.steps]);
  const activeStep = run.steps.find((step) => step.status === 'running');
  const failedStep = run.steps.find((step) => step.status === 'error');
  const activeRole = roleForStage((activeStep ?? failedStep)?.stage ?? run.steps.at(-1)?.stage ?? 'lead');
  const roles = useMemo(() => blocks.map((block) => block.role).filter((role, index, list) => list.indexOf(role) === index), [blocks]);

  // 最新的一次运行默认展开；新一轮开始后，旧的收起来只留摘要
  const [expanded, setExpanded] = useState(() => latest || run.status !== 'done');
  useEffect(() => {
    if (!latest) setExpanded(false);
  }, [latest]);

  const plan = run.steps.find((step) => step.artifact?.lead)?.artifact?.lead;
  const isAnswer = plan?.intent === 'answer';
  const written = run.steps.filter((step) => step.stage === 'engineer' && step.status === 'done');
  const repaired = written.filter((step) => step.repair).length;
  const lastQa = [...run.steps].reverse().find((step) => step.artifact?.qa)?.artifact?.qa;
  const failedChecks = lastQa?.checks.filter((check) => !check.passed).length ?? 0;
  const versionNumber = run.versionId ? project.versions.findIndex((version) => version.id === run.versionId) + 1 : 0;

  const statusLine = running
    ? activeStep
      ? `${activeStep.label} · 第 ${run.steps.indexOf(activeStep) + 1} / ${run.steps.length} 步`
      : '准备中'
    : run.status === 'done'
      ? isAnswer
        ? '已回答'
        : '已完成'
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
        {running ? (
          <AgentAvatar role={activeRole} active />
        ) : (
          <span className="flex shrink-0 -space-x-2" aria-hidden>
            {roles.map((role) => (
              <span key={role} className="rounded-full ring-2 ring-white">
                <AgentAvatar role={role} size={30} />
              </span>
            ))}
          </span>
        )}
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-label={expanded ? '收起这次运行的过程' : '展开这次运行的过程'}
          disabled={running}
          className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-neutral-900">
              {running ? AGENTS[activeRole].name : roles.length === 1 ? AGENTS[roles[0]].name : 'AI 团队'}
              {running && <span className="ml-2 text-xs font-normal text-neutral-400">{AGENTS[activeRole].title}</span>}
            </span>
            <span className="block truncate text-xs text-neutral-500" data-testid="agent-status">
              {statusLine}
            </span>
          </span>
        </button>
        {!running && !isAnswer && (
          <span className="shrink-0 text-neutral-400">
            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </span>
        )}
        <span className="shrink-0 font-mono text-xs tabular-nums text-neutral-400">{stopwatch(elapsed)}</span>
        {running && (
          <button
            type="button"
            onClick={() => stopRun(project.id)}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 transition hover:bg-neutral-100 active:scale-95"
          >
            <Square className="size-3 fill-current" />
            停止
          </button>
        )}
      </header>

      <ol className="px-4 py-3" aria-label="团队的工作过程">
        {blocks.map((block, index) => (
          <TimelineBlock key={`${run.id}-${index}`} block={block} last={index === blocks.length - 1} expanded={expanded} />
        ))}
      </ol>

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

      {run.status === 'done' && !isAnswer && (
        <Footer>
          <span className="text-neutral-500">
            {run.baseFiles ? '改了' : '写好了'} {written.length - repaired} 个文件
            {repaired > 0 && ` · 修复 ${repaired} 次`} · 用时 {durationText(elapsed)}
          </span>
          {lastQa && (
            <span className={lastQa.passed ? 'text-brand-600' : 'text-amber-600'}>
              {lastQa.passed ? '审查通过' : `审查还有 ${failedChecks} 项没过`}
            </span>
          )}
          {versionNumber > 0 && (
            <span className="ml-auto rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[11px] text-brand-700">v{versionNumber}</span>
          )}
        </Footer>
      )}
    </article>
  );
}

function TimelineBlock({ block, last, expanded }: { block: Block; last: boolean; expanded: boolean }) {
  const role = block.role;
  const active = block.steps.find((step) => step.status === 'running');
  const failed = block.steps.find((step) => step.status === 'error');
  const started = block.steps.some((step) => step.status !== 'pending');
  const settled = block.steps.every((step) => step.status === 'done' || step.status === 'skipped');
  const report = block.steps.find((step) => step.artifact?.qa)?.artifact?.qa;

  return (
    <li className="relative flex gap-3 pb-3 last:pb-0" data-block-role={role}>
      {!last && <span aria-hidden className="absolute bottom-[-8px] left-[10.5px] top-7 w-px bg-neutral-200" />}
      <span className="relative z-10 mt-0.5 shrink-0">
        <AgentAvatar role={role} size={22} active={Boolean(active)} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 items-center gap-2">
          <span className={`text-sm font-medium ${settled ? 'text-neutral-500' : 'text-neutral-800'}`}>{AGENTS[role].name}</span>
          {!expanded && <span className="min-w-0 truncate text-xs text-neutral-400">{summary(block, started, report)}</span>}
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {active?.draft && role !== 'engineer' && (
              <span className="font-mono text-[11px] tabular-nums text-neutral-400">{(active.draft ?? '').length} 字</span>
            )}
            <BlockIcon status={active ? 'running' : failed ? 'error' : settled ? 'done' : 'pending'} />
          </span>
        </div>
        {expanded && <div className="mt-1.5">{blockBody(block, active)}</div>}
      </div>
    </li>
  );
}

/** 收起时，名字后面的一句摘要 */
function summary(block: Block, started: boolean, report?: QaReport): string {
  if (!started) return '等待中';
  switch (block.role) {
    case 'lead':
      return '简报';
    case 'pm':
      return '需求卡';
    case 'design':
      return '设计板';
    case 'engineer': {
      const done = block.steps.filter((step) => step.status === 'done').length;
      return `${block.steps[0]?.repair ? '修了' : '写了'} ${done} 个文件`;
    }
    default:
      return report ? (report.passed ? '检查通过' : `${report.checks.filter((check) => !check.passed).length} 项没过`) : '';
  }
}

/** 展开时，每个人留下的产物 */
function blockBody(block: Block, active: StepState | undefined): ReactNode {
  const artifact = block.steps[0]?.artifact;
  const chars = (active?.draft ?? '').length;

  switch (block.role) {
    case 'lead':
      if (artifact?.lead) {
        return artifact.lead.intent === 'answer' ? (
          <p className="whitespace-pre-wrap text-[15px] leading-6 text-neutral-800">{artifact.lead.answer}</p>
        ) : (
          <BriefCard plan={artifact.lead} />
        );
      }
      return active ? <Working text="正在读需求，写简报" chars={chars} /> : null;
    case 'pm':
      if (artifact?.prd) return <PrdCard prd={artifact.prd} />;
      return active ? <Working text="正在写需求卡" chars={chars} /> : null;
    case 'design':
      if (artifact?.design) return <DesignCard design={artifact.design} />;
      return active ? <Working text="正在挑颜色、定组件" chars={chars} /> : null;
    case 'engineer':
      return (
        <>
          <ul className="space-y-1.5">
            {block.steps.map((step, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2 text-[13px]" data-step-status={step.status}>
                <StepIcon status={step.status} />
                <span className="font-mono text-xs text-neutral-700">{step.target}</span>
                {step.repair && <span className="rounded bg-amber-50 px-1 text-[11px] text-amber-700">修复</span>}
                <span className="ml-auto text-[11px] tabular-nums text-neutral-400">
                  {step.status === 'running' && step.draft ? `${lineCount(step.draft)} 行` : ''}
                </span>
                {step.error && <span className="w-full pl-6 text-xs text-red-600">{step.error}</span>}
              </li>
            ))}
          </ul>
          {active?.draft && <StreamingCode draft={active.draft} lines={lineCount(active.draft)} />}
        </>
      );
    default:
      if (artifact?.qa) return <QaList report={artifact.qa} />;
      return active ? <Working text="正在沙箱里把应用跑起来" chars={0} /> : null;
  }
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

function BlockIcon({ status }: { status: StepState['status'] }) {
  if (status === 'done') return <Check className="size-4 text-brand-600" strokeWidth={2.5} />;
  if (status === 'running') return <Loader2 className="size-4 animate-spin text-brand-600" />;
  if (status === 'error') return <X className="size-4 text-red-500" strokeWidth={2.5} />;
  return null;
}

/** 正在输出的那几秒：一小块动态占位，告诉用户谁在写、写了多少 */
function Working({ text, chars }: { text: string; chars: number }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3" data-testid="working">
      <div className="flex items-center justify-between gap-3 text-xs text-neutral-500">
        <span>{text}</span>
        {chars > 0 && <span className="font-mono tabular-nums text-neutral-400">{chars} 字</span>}
      </div>
      <div className="mt-2 space-y-1.5">
        <div className="skeleton h-2 w-4/5 rounded" />
        <div className="skeleton h-2 w-3/5 rounded" />
      </div>
    </div>
  );
}

function StreamingCode({ draft, lines }: { draft: string; lines: number }) {
  const tail = draft.trimEnd().split('\n').slice(-5).join('\n');
  return (
    <pre
      data-testid="streaming-code"
      className="mt-2 overflow-hidden rounded-lg bg-neutral-950 px-3 py-2 font-mono text-[11px] leading-5 text-neutral-300"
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
