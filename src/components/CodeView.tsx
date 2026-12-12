import { useEffect, useRef, useState } from 'react';
import { FILE_META, FILE_NAMES, type FileName, type Project } from '@/lib/protocol';

export function CodeView({ project }: { project: Project }) {
  const run = project.runs.find((item) => item.status === 'running');
  const writingTarget = run?.steps.find((step) => step.status === 'running')?.target;
  const [selected, setSelected] = useState<FileName>(writingTarget ?? 'index.html');

  // 工程师写到哪个文件，就自动切到哪个文件
  useEffect(() => {
    if (writingTarget) setSelected(writingTarget);
  }, [writingTarget]);

  const streaming = writingTarget === selected ? run?.steps.find((step) => step.target === selected)?.draft : undefined;
  const content = streaming ?? project.files[selected] ?? '';
  const isWriting = streaming !== undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-950" data-testid="code-pane">
      <div role="tablist" aria-label="文件" className="flex shrink-0 border-b border-neutral-800 pl-2">
        {FILE_NAMES.map((name) => {
          const active = name === selected;
          const written = Boolean(project.files[name]) || name === writingTarget;
          return (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(name)}
              className={`relative border-r border-neutral-800 px-3 py-2 font-mono text-xs transition first:rounded-tl-lg ${
                active ? 'bg-neutral-950 text-neutral-100' : 'bg-neutral-900 text-neutral-500 hover:text-neutral-300'
              }`}
            >
              <span className={`mr-1.5 inline-block size-1.5 rounded-full ${name === writingTarget ? 'animate-pulse bg-brand-400' : written ? 'bg-neutral-600' : 'bg-neutral-800'}`} />
              {name}
            </button>
          );
        })}
      </div>
      <CodeScroll content={content} writing={isWriting} language={FILE_META[selected].language} />
    </div>
  );
}

/** 带行号的代码区；流式输出时自动跟到最下面 */
function CodeScroll({ content, writing, language }: { content: string; writing: boolean; language: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && writing) el.scrollTop = el.scrollHeight;
  }, [content, writing]);

  const lines = content ? content.replace(/\n$/, '').split('\n') : [];

  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-auto py-3 font-mono text-[12.5px] leading-[1.65] text-neutral-300">
      {lines.length === 0 && !writing && <p className="px-6 text-neutral-600">这个文件还没有内容。</p>}
      <pre className="m-0" data-testid="code-content" data-language={language}>
        {lines.map((line, index) => (
          <div key={index} className="flex hover:bg-white/[0.03]">
            <span className="w-12 shrink-0 select-none pr-3 text-right text-neutral-700">{index + 1}</span>
            <span className="whitespace-pre-wrap break-all pr-6">{line || ' '}</span>
          </div>
        ))}
        {writing && (
          <div className="flex">
            <span className="w-12 shrink-0 select-none pr-3 text-right text-neutral-700">{lines.length + 1}</span>
            <span className="caret-blink pr-6">&nbsp;</span>
          </div>
        )}
      </pre>
    </div>
  );
}
