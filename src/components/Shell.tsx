import { useState } from 'react';
import { Menu } from 'lucide-react';
import { ChatPanel } from './ChatPanel';
import { Logo, Sidebar } from './Sidebar';
import { Workspace } from './Workspace';
import { useSprout } from '@/lib/store/sprout';

export function Shell() {
  // 没有选中项目时，欢迎页占满整个区域；选中项目后再分出右边的工作区
  const hasProject = useSprout((state) => Boolean(state.activeId));
  const activeTitle = useSprout((state) => state.activeProject()?.title);
  // 窄屏上项目列表是抽屉，从顶栏的按钮打开
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex h-full overflow-hidden bg-neutral-50 text-neutral-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-neutral-900 focus:px-3 focus:py-1.5 focus:text-sm focus:text-white"
      >
        跳到主要内容
      </a>

      {menuOpen && (
        <button
          type="button"
          aria-label="收起项目列表"
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-20 bg-neutral-900/30 lg:hidden"
        />
      )}
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-neutral-200 bg-white px-3 lg:hidden">
          <button
            type="button"
            aria-label="打开项目列表"
            onClick={() => setMenuOpen(true)}
            className="flex size-8 items-center justify-center rounded-lg text-neutral-600 transition hover:bg-neutral-100 active:scale-95"
          >
            <Menu className="size-4" />
          </button>
          <Logo size={18} />
          <span className="text-sm font-semibold tracking-tight">Sprout</span>
          {activeTitle && <span className="ml-auto truncate pl-3 text-xs text-neutral-500">{activeTitle}</span>}
        </header>

        <main id="main-content" className={`flex min-h-0 min-w-0 flex-1 ${hasProject ? 'flex-col lg:flex-row' : ''}`}>
          <section
            className={
              hasProject
                ? 'flex h-[46%] min-h-0 w-full flex-col border-b border-neutral-200 lg:h-full lg:w-[460px] lg:shrink-0 lg:border-b-0 lg:border-r'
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
    </div>
  );
}
