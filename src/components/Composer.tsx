import { useEffect, useRef } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { startRun, stopRun } from '@/lib/run';
import { useSprout } from '@/lib/store/sprout';

const MAX_HEIGHT = 144;

export function Composer({ wide = false }: { wide?: boolean }) {
  // 草稿放在全局状态里：预览区的「点选元素」也能往这里填话
  const value = useSprout((state) => state.composerDraft);
  const setValue = useSprout((state) => state.setComposerDraft);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const project = useSprout((state) => (state.activeId ? state.projects.find((item) => item.id === state.activeId) : undefined));
  const running = useSprout(
    (state) => state.projects.some((item) => item.id === state.activeId && item.runs.some((run) => run.status === 'running')),
  );

  // 输入框跟着内容长高，到上限后内部滚动
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  useEffect(() => {
    if (!running) textareaRef.current?.focus();
  }, [running, project?.id]);

  const submit = () => {
    const text = value.trim();
    if (!text || running) return;
    setValue('');
    void startRun(text);
  };

  return (
    <div className="shrink-0 border-t border-neutral-200 bg-white p-3">
    <div className={wide ? 'mx-auto w-full max-w-3xl' : undefined}>
      <div className="flex items-end gap-2 rounded-2xl border border-neutral-300 bg-white px-3 py-2 transition focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          maxLength={2000}
          data-testid="composer-input"
          aria-label="描述你的需求"
          placeholder={project ? '告诉工程师你想改什么…' : '描述你想做的应用…'}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            // 中文输入法选词时的回车不发送
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className="max-h-36 min-h-6 flex-1 resize-none bg-transparent text-[15px] leading-6 text-neutral-900 outline-none placeholder:text-neutral-400"
        />
        {running ? (
          <button
            type="button"
            aria-label="停止生成"
            title="停止生成"
            onClick={() => {
              if (project) stopRun(project.id);
            }}
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white transition hover:bg-neutral-700 active:scale-95"
          >
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="发送"
            title="发送"
            disabled={!value.trim()}
            onClick={submit}
            data-testid="composer-send"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 active:scale-95 disabled:bg-neutral-200 disabled:text-neutral-400"
          >
            <ArrowUp className="size-4" strokeWidth={2.5} />
          </button>
        )}
      </div>
      <p className="mt-1.5 px-1 text-[11px] text-neutral-500">Enter 发送，Shift + Enter 换行</p>
    </div>
    </div>
  );
}
