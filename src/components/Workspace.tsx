import { useState } from 'react';
import { BookOpen, Code2, MonitorSmartphone } from 'lucide-react';
import { CodeView } from './CodeView';
import { DocsView } from './DocsView';
import { Preview } from './Preview';
import { FILE_NAMES } from '@/lib/protocol';
import { useSprout } from '@/lib/store/sprout';

type TabId = 'preview' | 'docs' | 'code';

const TABS: { id: TabId; label: string; icon: typeof Code2 }[] = [
  { id: 'preview', label: '预览', icon: MonitorSmartphone },
  { id: 'docs', label: '文档', icon: BookOpen },
  { id: 'code', label: '代码', icon: Code2 },
];

export function Workspace() {
  const project = useSprout((state) => (state.activeId ? state.projects.find((item) => item.id === state.activeId) : undefined));
  const [tab, setTab] = useState<TabId>('preview');
  const renameProject = useSprout((state) => state.renameProject);

  const fileCount = FILE_NAMES.filter((name) => project?.files?.[name]).length;
  const hasDocs = Boolean(project?.prd || project?.design);

  if (!project || (fileCount === 0 && !hasDocs)) {
    return (
      <section className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-neutral-100 px-6 text-center">
        <div className="flex size-16 items-center justify-center rounded-3xl border border-dashed border-neutral-300 bg-white text-3xl">
          🌱
        </div>
        <p className="text-sm text-neutral-500">你做好的应用会显示在这里</p>
        <p className="max-w-xs text-xs leading-5 text-neutral-500">
          在左边写下想法，工程师写完代码，这里就会长出一个可以直接操作的应用。
        </p>
      </section>
    );
  }

  // 代码还没写出来、但需求卡或设计板已经有了：这一页先只看文档，写代码时不必切走
  const tabs = fileCount === 0 ? TABS.filter((item) => item.id === 'docs') : TABS;
  const active: TabId = tabs.some((item) => item.id === tab) ? tab : 'docs';

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-neutral-100">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-neutral-200 bg-white px-3">
        <div role="tablist" aria-label="工作区" className="flex shrink-0 rounded-lg bg-neutral-100 p-0.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active === item.id}
              onClick={() => setTab(item.id)}
              data-testid={`tab-${item.id}`}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition active:scale-95 ${
                active === item.id ? 'bg-white font-medium text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              <item.icon className="size-3.5" />
              {item.label}
            </button>
          ))}
        </div>
        <input
          value={project.title}
          aria-label="项目名称"
          maxLength={40}
          onChange={(event) => renameProject(project.id, event.target.value)}
          className="min-w-0 flex-1 truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-sm text-neutral-700 outline-none transition hover:border-neutral-200 focus:border-brand-400 focus:bg-white"
        />
        <span className="hidden shrink-0 text-[11px] text-neutral-500 sm:inline">
          {fileCount > 0 ? `${fileCount} 个文件 · 原生 HTML / CSS / JS` : '需求与设计'}
        </span>
      </header>
      {active === 'preview' ? (
        <Preview project={project} />
      ) : active === 'docs' ? (
        <DocsView project={project} />
      ) : (
        <CodeView project={project} />
      )}
    </section>
  );
}
