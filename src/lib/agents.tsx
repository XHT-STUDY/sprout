import type { LucideIcon } from 'lucide-react';
import { Code2, Compass, FileText, Palette, ShieldCheck } from 'lucide-react';

export type RoleId = 'lead' | 'pm' | 'design' | 'engineer' | 'qa';

export interface AgentInfo {
  name: string;
  title: string;
  /** 头像底色 */
  color: string;
  /** 浅色底 + 深色字，用于标签 */
  soft: string;
  /** 产物卡片的描边和底色 */
  card: string;
  icon: LucideIcon;
}

export const AGENTS: Record<RoleId, AgentInfo> = {
  lead: {
    name: '领队',
    title: '拆需求、派活',
    color: 'bg-amber-500',
    soft: 'bg-amber-50 text-amber-700',
    card: 'border-amber-200 bg-amber-50/60',
    icon: Compass,
  },
  pm: {
    name: '产品经理',
    title: '写需求卡',
    color: 'bg-violet-500',
    soft: 'bg-violet-50 text-violet-700',
    card: 'border-violet-200 bg-violet-50/60',
    icon: FileText,
  },
  design: {
    name: '设计师',
    title: '出设计板',
    color: 'bg-pink-500',
    soft: 'bg-pink-50 text-pink-700',
    card: 'border-pink-200 bg-pink-50/60',
    icon: Palette,
  },
  engineer: {
    name: '工程师',
    title: '写代码',
    color: 'bg-sky-500',
    soft: 'bg-sky-50 text-sky-700',
    card: 'border-sky-200 bg-sky-50/60',
    icon: Code2,
  },
  qa: {
    name: '审查员',
    title: '检查运行结果',
    color: 'bg-emerald-600',
    soft: 'bg-emerald-50 text-emerald-700',
    card: 'border-emerald-200 bg-emerald-50/60',
    icon: ShieldCheck,
  },
};

export function roleForStage(stage: string): RoleId {
  switch (stage) {
    case 'lead':
      return 'lead';
    case 'pm':
      return 'pm';
    case 'design':
      return 'design';
    case 'qa':
      return 'qa';
    default:
      return 'engineer';
  }
}

export function AgentAvatar({ role, size = 32, active = false }: { role: RoleId; size?: number; active?: boolean }) {
  const agent = AGENTS[role];
  const Icon = agent.icon;
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full text-white ${agent.color}`}
      style={{ width: size, height: size }}
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2} />
      {active && (
        <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-white bg-brand-500">
          <span className="absolute inset-0 animate-ping rounded-full bg-brand-500" />
        </span>
      )}
    </span>
  );
}
