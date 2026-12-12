import { bridgeMessageSchema } from '../protocol.ts';
import { buildDocument } from './assemble.ts';

const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups';

export interface ProbeResult {
  ready: boolean;
  errors: string[];
  logs: string[];
  interactive: number;
  /** 页面上能看到的文字有多少 */
  textLength: number;
}

export interface ProbeOptions {
  /** 页面就绪后再观察多久，用来捕捉稍后才冒出来的错误 */
  graceMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * 在一个看不见的沙箱 iframe 里把应用跑起来，收集它的运行结果。
 * 审查员靠它知道应用「跑起来到底怎么样」，而不只是看代码。
 */
export function probeRuntime(files: Record<string, string>, options: ProbeOptions = {}): Promise<ProbeResult> {
  const graceMs = options.graceMs ?? 1500;
  const timeoutMs = options.timeoutMs ?? 6000;

  return new Promise((resolve) => {
    const result: ProbeResult = { ready: false, errors: [], logs: [], interactive: 0, textLength: 0 };
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', SANDBOX);
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;visibility:hidden;';

    let graceTimer: number | undefined;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeoutTimer);
      window.clearTimeout(graceTimer);
      window.removeEventListener('message', onMessage);
      options.signal?.removeEventListener('abort', finish);
      iframe.remove();
      resolve(result);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      const parsed = bridgeMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === 'ready') {
        result.ready = true;
        window.clearTimeout(graceTimer);
        graceTimer = window.setTimeout(finish, graceMs);
      } else if (message.type === 'error') {
        result.errors.push(message.message);
      } else if (message.type === 'stats') {
        result.interactive = message.interactive;
        result.textLength = message.textLength ?? 0;
      } else if (message.type === 'console') {
        if (result.logs.length < 100) result.logs.push(`[${message.level}] ${message.args.join(' ')}`);
      }
    };

    const timeoutTimer = window.setTimeout(finish, timeoutMs);
    window.addEventListener('message', onMessage);
    options.signal?.addEventListener('abort', finish, { once: true });
    document.body.appendChild(iframe);
    iframe.srcdoc = buildDocument(files);
  });
}
