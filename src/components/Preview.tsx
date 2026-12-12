import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Eraser, History, Monitor, MousePointerClick, RefreshCw, Smartphone, Terminal, Wrench, X } from 'lucide-react';
import { buildDocument, isComplete } from '@/lib/runtime/assemble';
import { usePreviewBridge } from '@/lib/runtime/usePreviewBridge';
import { durationText } from '@/lib/format';
import { FILE_NAMES, type Project } from '@/lib/protocol';
import { startRun } from '@/lib/run';
import { useSprout } from '@/lib/store/sprout';

type Device = 'desktop' | 'mobile';

const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups';
/** 点选的元素最多带这么多字符进输入框 */
const PICK_REFERENCE_LIMIT = 300;

export function Preview({ project }: { project: Project }) {
  const mountKey = useSprout((state) => state.mountKey);
  const runtime = useSprout((state) => state.runtime);
  const patchRuntime = useSprout((state) => state.patchRuntime);
  const pushRuntimeError = useSprout((state) => state.pushRuntimeError);
  const pushRuntimeLog = useSprout((state) => state.pushRuntimeLog);
  const remount = useSprout((state) => state.remount);
  const restoreVersion = useSprout((state) => state.restoreVersion);
  const [device, setDevice] = useState<Device>('desktop');
  const [restoredTo, setRestoredTo] = useState<string | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);

  // 有新版本生成出来时，版本下拉框回到最新
  const versionCount = project.versions.length;
  useEffect(() => {
    setRestoredTo(null);
  }, [versionCount]);

  const { iframeRef, post } = usePreviewBridge((message) => {
    switch (message.type) {
      case 'ready':
        patchRuntime({ readyAt: Date.now() });
        // 预览重新加载后点选模式会失效，需要重新打开
        if (pickingRef.current) post({ type: 'pickMode', on: true });
        break;
      case 'stats':
        patchRuntime({ interactive: message.interactive });
        break;
      case 'console':
        pushRuntimeLog(message.level, message.args);
        break;
      case 'error':
        pushRuntimeError(message.message);
        break;
      case 'pick': {
        togglePick(false);
        const current = useSprout.getState().composerDraft.trim();
        const reference = `「${message.text.slice(0, 40) || message.selector}」\n${compactSnippet(message.snippet)}`;
        useSprout.getState().setComposerDraft(
          current ? `${current}\n\n选中的元素：${reference}` : `请修改这个元素：${reference}\n我的要求：`,
        );
        window.setTimeout(() => window.document.querySelector<HTMLElement>('[data-testid="composer-input"]')?.focus(), 0);
        break;
      }
      default:
        break;
    }
  });

  function togglePick(next: boolean) {
    pickingRef.current = next;
    setPicking(next);
    post({ type: 'pickMode', on: next });
  }

  // mountKey 变化时强制重新生成文档，等于刷新预览
  const document = useMemo(() => buildDocument(project.files), [project.files, mountKey]);

  const run = project.runs.find((item) => item.status === 'running');
  const building = Boolean(run) && !isComplete(project.files);
  const doneCount = FILE_NAMES.filter((name) => project.files[name]).length;
  const latestVersion = project.versions.at(-1);
  const currentVersionId = restoredTo ?? latestVersion?.id ?? '';
  const errorCount = runtime.errors.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
      <div className="flex h-11 shrink-0 items-center gap-1.5 border-b border-neutral-200 bg-white px-3">
        <div role="group" aria-label="预览尺寸" className="flex rounded-md bg-neutral-100 p-0.5">
          <DeviceButton active={device === 'desktop'} onClick={() => setDevice('desktop')} label="桌面宽度">
            <Monitor className="size-3.5" />
          </DeviceButton>
          <DeviceButton active={device === 'mobile'} onClick={() => setDevice('mobile')} label="手机宽度">
            <Smartphone className="size-3.5" />
          </DeviceButton>
        </div>
        <button
          type="button"
          onClick={remount}
          title="重新加载预览"
          aria-label="重新加载预览"
          className={toolClass}
        >
          <RefreshCw className="size-3.5" />
        </button>
        {isComplete(project.files) && (
          <button
            type="button"
            onClick={() => togglePick(!picking)}
            aria-pressed={picking}
            aria-label="点选预览里的元素"
            title="点选预览里的元素，告诉团队你想改哪里"
            data-testid="pick-toggle"
            className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-xs transition active:scale-95 ${
              picking ? 'bg-brand-600 text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <MousePointerClick className="size-3.5" />
            <span className="hidden sm:inline">点选</span>
          </button>
        )}

        {errorCount > 0 && (
          <button
            type="button"
            onClick={() => setConsoleOpen(true)}
            title="查看运行时错误"
            data-testid="runtime-error-pill"
            className="flex h-7 items-center gap-1 rounded-full bg-red-50 px-2 text-[11px] font-medium text-red-600 transition hover:bg-red-100"
          >
            <AlertCircle className="size-3" />
            运行时错误 {errorCount}
          </button>
        )}

        {project.versions.length > 0 && (
          <label className="ml-auto flex min-w-0 items-center gap-1.5 text-xs text-neutral-500">
            <History className="size-3.5 shrink-0" />
            <span className="sr-only">版本</span>
            <select
              aria-label="版本"
              data-testid="version-select"
              value={currentVersionId}
              onChange={(event) => {
                restoreVersion(project.id, event.target.value);
                setRestoredTo(event.target.value);
              }}
              className="min-w-0 max-w-36 rounded-md border border-neutral-200 bg-white py-1 pl-2 pr-1 text-xs text-neutral-700 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100 sm:max-w-48"
            >
              {project.versions.map((version, index) => (
                <option key={version.id} value={version.id}>
                  v{index + 1}
                  {index === project.versions.length - 1 ? '（最新）' : ''} · {version.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-[linear-gradient(to_right,rgba(0,0,0,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(0,0,0,0.035)_1px,transparent_1px)] bg-[size:24px_24px] p-4">
        <div
          className={`mx-auto h-full overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition-[max-width] duration-300 ${
            device === 'mobile' ? 'max-w-[390px]' : 'max-w-none'
          }`}
        >
          <iframe
            ref={iframeRef}
            title="应用预览"
            data-testid="preview-frame"
            sandbox={SANDBOX}
            srcDoc={document}
            className="h-full w-full border-0 bg-white"
          />
        </div>

        {picking && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center pt-3">
            <p className="rounded-full bg-neutral-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg">
              在下面的应用里点一下想改的元素
            </p>
          </div>
        )}

        {building && run && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/70 backdrop-blur-[2px]">
            <div className="pointer-events-auto w-72 rounded-2xl border border-neutral-200 bg-white p-5 text-center shadow-lg">
              <p className="text-sm font-medium text-neutral-800">应用正在生成</p>
              <p className="mt-1 text-xs text-neutral-500">
                工程师已写好 {doneCount} / {FILE_NAMES.length} 个文件
              </p>
              <div className="mt-4 flex gap-1.5">
                {FILE_NAMES.map((name, index) => (
                  <span
                    key={name}
                    className={`h-1.5 flex-1 rounded-full ${
                      project.files[name] ? 'bg-brand-500' : index === doneCount ? 'skeleton' : 'bg-neutral-200'
                    }`}
                  />
                ))}
              </div>
              <p className="mt-3 text-[11px] text-neutral-500">全程需要 40–90 秒，可以先看看左边团队在做什么</p>
            </div>
          </div>
        )}
      </div>

      {consoleOpen && <ConsolePanel onClose={() => setConsoleOpen(false)} />}

      {runtime.readyAt && latestVersion && !building && (
        <div className="flex h-8 shrink-0 items-center gap-3 border-t border-neutral-200 bg-white px-3 text-[11px] text-neutral-500">
          <span>可交互元素 {runtime.interactive ?? 0} 个</span>
          {errorCount === 0 && <span className="text-brand-600">运行正常</span>}
          <button
            type="button"
            onClick={() => setConsoleOpen((value) => !value)}
            aria-expanded={consoleOpen}
            data-testid="console-toggle"
            className={`ml-auto flex h-6 items-center gap-1.5 rounded px-1.5 transition hover:bg-neutral-100 ${
              consoleOpen ? 'text-neutral-800' : 'text-neutral-500'
            }`}
          >
            <Terminal className="size-3" />
            控制台
            <span className="font-mono tabular-nums">{runtime.logs.length + errorCount}</span>
          </button>
          <span>
            v{project.versions.length} · {durationText(Date.now() - latestVersion.createdAt)}前
          </span>
        </div>
      )}
    </div>
  );
}

const toolClass =
  'flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-800 active:scale-95';

/** 点选出来的元素：压成一行，太长的只留开标签和一段文字 */
function compactSnippet(snippet: string): string {
  const flat = snippet.replace(/\s+/g, ' ').trim();
  return flat.length > PICK_REFERENCE_LIMIT ? `${flat.slice(0, PICK_REFERENCE_LIMIT)}…` : flat;
}

/** 生成应用的运行时输出：报错和 console 都在这里 */
function ConsolePanel({ onClose }: { onClose: () => void }) {
  const runtime = useSprout((state) => state.runtime);
  const patchRuntime = useSprout((state) => state.patchRuntime);

  const entries = useMemo(
    () =>
      [
        ...runtime.errors.map((item) => ({ at: item.at, level: 'error' as const, text: item.message })),
        ...runtime.logs.map((item) => ({ at: item.at, level: item.level, text: item.args.join(' ') })),
      ].sort((a, b) => a.at - b.at),
    [runtime],
  );

  const handOver = () => {
    const text = [
      '应用运行的时候报错了：',
      ...runtime.errors.slice(0, 5).map((item) => `- ${item.message}`),
      '请修复这些报错。',
    ].join('\n');
    void startRun(text);
  };

  return (
    <div className="flex h-44 shrink-0 flex-col border-t border-neutral-800 bg-neutral-950 text-neutral-300" data-testid="console-panel">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-neutral-800 px-3 text-xs text-neutral-400">
        <Terminal className="size-3.5" />
        <span>控制台</span>
        <span className="font-mono tabular-nums">
          {runtime.errors.length} 个错误 · {runtime.logs.length} 条输出
        </span>
        {runtime.errors.length > 0 && (
          <button
            type="button"
            onClick={handOver}
            data-testid="fix-errors"
            className="flex h-6 items-center gap-1 rounded-md bg-brand-600 px-2 font-medium text-white transition hover:bg-brand-700 active:scale-95"
          >
            <Wrench className="size-3" />
            交给工程师修
          </button>
        )}
        <button
          type="button"
          onClick={() => patchRuntime({ errors: [], logs: [] })}
          aria-label="清空控制台"
          title="清空"
          className="ml-auto flex h-6 w-6 items-center justify-center rounded transition hover:bg-neutral-800 hover:text-neutral-100"
        >
          <Eraser className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起控制台"
          title="收起"
          className="flex h-6 w-6 items-center justify-center rounded transition hover:bg-neutral-800 hover:text-neutral-100"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1.5 font-mono text-xs leading-5">
        {entries.length === 0 && <p className="px-3 text-neutral-600">应用没有任何输出。</p>}
        {entries.map((entry, index) => (
          <div key={`${entry.at}-${index}`} className={`flex gap-2 px-3 py-0.5 ${entry.level === 'error' ? 'text-red-300' : 'text-neutral-400'}`}>
            <span className="w-9 shrink-0 uppercase text-neutral-600">{entry.level}</span>
            <span className="min-w-0 break-words whitespace-pre-wrap">{entry.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DeviceButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-6 w-7 items-center justify-center rounded transition ${
        active ? 'bg-white text-neutral-800 shadow-sm' : 'text-neutral-500 hover:text-neutral-700'
      }`}
    >
      {children}
    </button>
  );
}
