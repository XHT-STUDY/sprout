import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, History, Monitor, RefreshCw, Smartphone } from 'lucide-react';
import { buildDocument, isComplete } from '@/lib/runtime/assemble';
import { usePreviewBridge } from '@/lib/runtime/usePreviewBridge';
import { durationText } from '@/lib/format';
import { FILE_NAMES, type Project } from '@/lib/protocol';
import { useSprout } from '@/lib/store/sprout';

type Device = 'desktop' | 'mobile';

const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups';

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

  // 有新版本生成出来时，版本下拉框回到最新
  const versionCount = project.versions.length;
  useEffect(() => {
    setRestoredTo(null);
  }, [versionCount]);

  const { iframeRef } = usePreviewBridge((message) => {
    switch (message.type) {
      case 'ready':
        patchRuntime({ readyAt: Date.now() });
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
      default:
        break;
    }
  });

  // mountKey 变化时强制重新生成文档，等于刷新预览
  const document = useMemo(() => buildDocument(project.files), [project.files, mountKey]);

  const run = project.runs.find((item) => item.status === 'running');
  const building = Boolean(run) && !isComplete(project.files);
  const doneCount = FILE_NAMES.filter((name) => project.files[name]).length;
  const latestVersion = project.versions.at(-1);
  const currentVersionId = restoredTo ?? latestVersion?.id ?? '';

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
          className="flex size-7 items-center justify-center rounded-md text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-800 active:scale-95"
        >
          <RefreshCw className="size-3.5" />
        </button>

        {runtime.errors.length > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-600" title={runtime.errors[0]?.message}>
            <AlertTriangle className="size-3" />
            运行时错误 {runtime.errors.length}
          </span>
        )}

        {project.versions.length > 0 && (
          <label className="ml-auto flex items-center gap-1.5 text-xs text-neutral-500">
            <History className="size-3.5" />
            <span className="sr-only">版本</span>
            <select
              aria-label="版本"
              data-testid="version-select"
              value={currentVersionId}
              onChange={(event) => {
                restoreVersion(project.id, event.target.value);
                setRestoredTo(event.target.value);
              }}
              className="max-w-48 rounded-md border border-neutral-200 bg-white py-1 pl-2 pr-1 text-xs text-neutral-700 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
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
              <p className="mt-3 text-[11px] text-neutral-400">全程需要 40–90 秒，可以先看看左边工程师写的代码</p>
            </div>
          </div>
        )}
      </div>

      {runtime.readyAt && latestVersion && !building && (
        <div className="flex h-8 shrink-0 items-center gap-3 border-t border-neutral-200 bg-white px-3 text-[11px] text-neutral-400">
          <span>可交互元素 {runtime.interactive ?? 0} 个</span>
          {runtime.errors.length === 0 && <span className="text-brand-600">运行正常</span>}
          <span className="ml-auto">
            v{project.versions.length} · {durationText(Date.now() - latestVersion.createdAt)}前
          </span>
        </div>
      )}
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
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-6 w-7 items-center justify-center rounded transition ${
        active ? 'bg-white text-neutral-800 shadow-sm' : 'text-neutral-400 hover:text-neutral-700'
      }`}
    >
      {children}
    </button>
  );
}
