import { FileText, Palette } from 'lucide-react';
import { DesignCard, PrdCard } from './artifacts';
import type { Project } from '@/lib/protocol';

/** 团队写出来的两份文档：需求卡和设计板 */
export function DocsView({ project }: { project: Project }) {
  if (!project.prd && !project.design) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-neutral-100 px-6 text-center" data-testid="docs-pane">
        <div className="flex size-16 items-center justify-center rounded-3xl border border-dashed border-neutral-300 bg-white text-3xl">
          📋
        </div>
        <p className="text-sm text-neutral-500">还没有需求卡和设计板</p>
        <p className="max-w-xs text-xs leading-5 text-neutral-400">
          在左边写下想法，产品经理和设计师会先把需求和视觉方案写在这里，再交给工程师。
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-100 p-5" data-testid="docs-pane">
      <div className="mx-auto grid max-w-4xl items-start gap-4 md:grid-cols-2">
        {project.prd ? (
          <PrdCard prd={project.prd} size="lg" />
        ) : (
          <Missing icon={FileText} text="这个项目是在产品经理加入之前做的，没有需求卡。" />
        )}
        {project.design ? (
          <DesignCard design={project.design} size="lg" />
        ) : (
          <Missing icon={Palette} text="这个项目是在设计师加入之前做的，没有设计板。" />
        )}
      </div>
    </div>
  );
}

function Missing({ icon: Icon, text }: { icon: typeof FileText; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-dashed border-neutral-300 bg-white/60 p-5 text-sm text-neutral-500">
      <Icon className="size-5 shrink-0 text-neutral-400" />
      <p className="leading-6">{text}</p>
    </div>
  );
}
