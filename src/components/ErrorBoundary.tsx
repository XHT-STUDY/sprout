import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/**
 * 顶层的最后一道兜底：界面上哪里抛了异常，也不该让整个页面变白。
 * 出错时给一句人话和一个重新加载的按钮，已经存下来的项目不受影响。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[sprout] 界面出错', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center bg-neutral-50 px-6 text-center">
        <div className="max-w-sm space-y-3">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-red-50 text-2xl">🥀</div>
          <h1 className="text-lg font-semibold text-neutral-900">界面出了点问题</h1>
          <p className="text-sm leading-6 text-neutral-500">
            你的项目都存在这台设备的浏览器里，没有丢。重新加载一下一般就能恢复。
          </p>
          <code className="block rounded-lg bg-white px-3 py-2 text-left font-mono text-xs break-all text-red-700 ring-1 ring-red-100">
            {this.state.error.message || '未知错误'}
          </code>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 active:scale-95"
          >
            重新加载
          </button>
        </div>
      </div>
    );
  }
}
