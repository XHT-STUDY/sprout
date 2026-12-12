import { useEffect } from 'react';
import { Shell } from '@/components/Shell';
import { fetchHealth } from '@/lib/api';
import { useSprout } from '@/lib/store/sprout';

export default function App() {
  const hydrate = useSprout((state) => state.hydrate);
  const loaded = useSprout((state) => state.loaded);

  useEffect(() => {
    void hydrate();
    fetchHealth()
      .then((health) => useSprout.getState().setHealth(health))
      .catch(() => useSprout.getState().setHealth(null));
  }, [hydrate]);

  useEffect(() => {
    // 地址栏记住当前项目：刷新、复制链接都能回到同一个项目
    const syncHash = () => {
      const id = useSprout.getState().activeId;
      const hash = id ? `#/p/${id}` : '';
      if (window.location.hash !== hash) window.history.replaceState(null, '', `${window.location.pathname}${hash}`);
    };
    const unsubscribe = useSprout.subscribe((state, previous) => {
      if (state.activeId !== previous.activeId) syncHash();
    });
    const onHashChange = () => {
      const id = /#\/p\/([A-Za-z0-9-]+)/.exec(window.location.hash)?.[1] ?? null;
      useSprout.getState().selectProject(id);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      unsubscribe();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  if (!loaded) {
    return (
      <div className="flex h-full items-center justify-center bg-neutral-50">
        <p className="text-sm text-neutral-400">正在打开工作区…</p>
      </div>
    );
  }
  return <Shell />;
}
