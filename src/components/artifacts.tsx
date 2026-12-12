import type { ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { AGENTS, type RoleId } from '@/lib/agents';
import type { Design, LeadPlan, Prd, QaReport } from '@/lib/protocol';

type Size = 'sm' | 'lg';

const STEP_NAMES = { pm: '产品经理', design: '设计师', engineer: '工程师' } as const;

/**
 * 团队产物的卡片：简报、需求卡、设计板、检查清单。
 * 对话里的时间线用小号，工作区的「文档」页用大号。
 */
function Card({ role, label, size, className, children }: { role: RoleId; label: string; size: Size; className?: string; children: ReactNode }) {
  return (
    <section className={`rounded-xl border ${AGENTS[role].card} ${size === 'sm' ? 'p-3' : 'bg-white p-5 shadow-sm'} ${className ?? ''}`} aria-label={label}>
      <h3 className={`mb-2 font-medium tracking-wide text-neutral-500 ${size === 'sm' ? 'text-[11px]' : 'text-xs'}`}>{label}</h3>
      {children}
    </section>
  );
}

const body = (size: Size) => (size === 'sm' ? 'text-[13px] leading-5' : 'text-sm leading-6');
const muted = (size: Size) => (size === 'sm' ? 'text-xs leading-5' : 'text-[13px] leading-6');

export function BriefCard({ plan, size = 'sm' }: { plan: LeadPlan; size?: Size }) {
  const touched = plan.intent === 'modify' && plan.files?.length ? plan.files : undefined;
  return (
    <Card role="lead" label="简报" size={size}>
      <p className={`${body(size)} text-neutral-800`}>{plan.brief}</p>
      {plan.steps.length > 0 && (
        <p className={`mt-2 ${muted(size)} text-neutral-500`}>
          接下来：{plan.steps.map((step) => STEP_NAMES[step]).join(' → ')}
          {touched && `，只改 ${touched.join('、')}`}
        </p>
      )}
    </Card>
  );
}

export function PrdCard({ prd, size = 'sm' }: { prd: Prd; size?: Size }) {
  return (
    <Card role="pm" label="需求卡" size={size}>
      <p className={`${size === 'sm' ? 'text-sm' : 'text-base'} font-semibold text-neutral-900`}>{prd.name}</p>
      <p className={`${muted(size)} mt-0.5 text-neutral-600`}>{prd.oneLiner}</p>
      <p className={muted(size)}><span className="text-neutral-500">给谁用：</span><span className="text-neutral-700">{prd.audience}</span></p>
      <ul className="mt-2 space-y-1">
        {prd.features.map((feature) => (
          <li key={feature} className={`flex gap-1.5 ${body(size)} text-neutral-800`}>
            <Check className={`${size === 'sm' ? 'mt-[3px] size-3.5' : 'mt-1 size-4'} shrink-0 text-violet-500`} strokeWidth={2.5} />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <Chips label="页面区域" items={prd.views} size={size} />
      <Chips label="数据" items={prd.entities} size={size} />
    </Card>
  );
}

export function DesignCard({ design, size = 'sm' }: { design: Design; size?: Size }) {
  return (
    <Card role="design" label="设计板" size={size}>
      <div className={`flex overflow-hidden rounded-lg border border-black/5 ${size === 'sm' ? 'h-10' : 'h-14'}`}>
        {design.palette.map((color) => (
          <span key={`${color.hex}-${color.name}`} style={{ background: color.hex }} className="flex-1" title={`${color.name} ${color.hex}`} />
        ))}
      </div>
      <ul className="mt-2.5 space-y-1">
        {design.palette.map((color) => (
          <li key={`${color.hex}-${color.name}`} className={`flex items-center gap-2 ${size === 'sm' ? 'text-xs' : 'text-[13px]'}`}>
            <span className="size-3 shrink-0 rounded-sm border border-black/10" style={{ background: color.hex }} />
            <span className="text-neutral-700">{color.name}</span>
            <span className="font-mono uppercase text-neutral-500">{color.hex}</span>
            <span className="min-w-0 flex-1 truncate text-right text-neutral-500">{color.usage}</span>
          </li>
        ))}
      </ul>
      <p className={`mt-2.5 ${body(size)} text-neutral-800`}>{design.mood}</p>
      <p className={`${muted(size)} text-neutral-500`}>{design.fontStack}</p>
      <Chips label="组件" items={design.components} size={size} />
    </Card>
  );
}

export function QaList({ report, size = 'sm' }: { report: QaReport; size?: Size }) {
  return (
    <Card role="qa" label="检查清单" size={size} className={report.passed ? undefined : 'border-red-200 bg-red-50/60'}>
      <ul className="space-y-1.5">
        {report.checks.map((check) => (
          <li key={check.id} className="flex gap-2" data-qa-passed={check.passed}>
            {check.passed ? (
              <Check className={`${size === 'sm' ? 'mt-[3px] size-3.5' : 'mt-1 size-4'} shrink-0 text-emerald-600`} strokeWidth={2.5} />
            ) : (
              <X className={`${size === 'sm' ? 'mt-[3px] size-3.5' : 'mt-1 size-4'} shrink-0 text-red-500`} strokeWidth={2.5} />
            )}
            <span className="min-w-0">
              <span className={`block ${body(size)} text-neutral-800`}>{check.label}</span>
              <span className={`block break-words ${muted(size)} text-neutral-500`}>{check.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Chips({ label, items, size }: { label: string; items: string[]; size: Size }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      <span className={`${muted(size)} mr-0.5 text-neutral-500`}>{label}</span>
      {items.map((item) => (
        <span key={item} className="rounded-md bg-white px-1.5 py-0.5 text-xs leading-5 text-neutral-700 ring-1 ring-neutral-200/80">
          {item}
        </span>
      ))}
    </div>
  );
}
