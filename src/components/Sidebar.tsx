import { Plus, Trash2 } from 'lucide-react';
import { useSprout } from '@/lib/store/sprout';
import { timeAgo } from '@/lib/format';

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21V11"
        stroke="var(--color-brand-600)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M12 12C12 8.7 9.3 6 6 6v1.5A4.5 4.5 0 0 0 10.5 12H12Z"
        fill="var(--color-brand-500)"
      />
      <path
        d="M12 9c0-3.3 2.7-6 6-6v1.5A4.5 4.5 0 0 1 13.5 9H12Z"
        fill="var(--color-brand-400)"
      />
    </svg>
  );
}

export function Sidebar() {
  const projects = useSprout((state) => state.projects);
  const activeId = useSprout((state) => state.activeId);
  const selectProject = useSprout((state) => state.selectProject);
  const createProject = useSprout((state) => state.createProject);
  const deleteProject = useSprout((state) => state.deleteProject);
  const health = useSprout((state) => state.health);
  const loadError = useSprout((state) => state.loadError);

  return (
    <aside className="flex w-[236px] shrink-0 flex-col border-r border-neutral-200 bg-white">
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">Sprout</span>
      </div>

      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={() => createProject('')}
          className="flex w-full items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-neutral-700 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700 active:scale-[0.99]"
        >
          <Plus className="size-4" />
          新建项目
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="项目列表">
        {projects.length === 0 && (
          <p className="px-2 py-3 text-xs leading-5 text-neutral-400">还没有项目。在右边写下你的想法，第一个项目就长出来了。</p>
        )}
        <ul className="space-y-0.5">
          {projects.map((project) => {
            const active = project.id === activeId;
            return (
              <li key={project.id}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => selectProject(project.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') selectProject(project.id);
                  }}
                  className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
                    active ? 'bg-brand-50 font-medium text-brand-800' : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={project.title}>
                      {project.title}
                    </span>
                    <span className="block truncate text-[11px] font-normal text-neutral-400">{timeAgo(project.updatedAt)}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`删除项目「${project.title}」`}
                    title="删除项目"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (window.confirm(`删除「${project.title}」？这个项目里的对话和版本都会一起删除。`)) deleteProject(project.id);
                    }}
                    className="rounded p-1 text-neutral-400 opacity-0 transition hover:bg-neutral-200 hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      <footer className="shrink-0 border-t border-neutral-200 px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-neutral-500" data-testid="model-status">
          <span className={`size-2 shrink-0 rounded-full ${health?.configured ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <span className="min-w-0 truncate">
            {health ? (health.configured ? `模型已就绪 · ${health.model}` : '尚未配置模型密钥') : '正在连接模型…'}
          </span>
        </div>
        {loadError && <p className="mt-1.5 text-xs text-amber-600">{loadError}</p>}
        {!health?.configured && health && (
          <p className="mt-1.5 text-xs leading-5 text-neutral-400">
            现在只能浏览已有项目。把模型密钥配置好后就能生成新的应用。
          </p>
        )}
      </footer>
    </aside>
  );
}
