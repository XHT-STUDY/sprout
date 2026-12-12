import { ChatPanel } from './ChatPanel';
import { Sidebar } from './Sidebar';
import { Workspace } from './Workspace';
import { useSprout } from '@/lib/store/sprout';

export function Shell() {
  // 没有选中项目时，欢迎页占满整个区域；选中项目后再分出右边的工作区
  const hasProject = useSprout((state) => Boolean(state.activeId));

  return (
    <div className="flex h-full overflow-hidden bg-neutral-50 text-neutral-900">
      <Sidebar />
      <main className={`flex min-w-0 flex-1 ${hasProject ? 'flex-col lg:flex-row' : ''}`}>
        <section
          className={
            hasProject
              ? 'flex h-[45%] min-h-0 w-full flex-col border-b border-neutral-200 lg:h-full lg:w-[460px] lg:shrink-0 lg:border-b-0 lg:border-r'
              : 'flex min-h-0 min-w-0 flex-1 flex-col'
          }
        >
          <ChatPanel />
        </section>
        {hasProject && (
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <Workspace />
          </section>
        )}
      </main>
    </div>
  );
}
