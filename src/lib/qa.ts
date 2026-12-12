import { staticChecks } from './qa-static.ts';
import { probeRuntime } from './runtime/probe.ts';
import type { QaCheck, QaReport } from './protocol.ts';

export interface QaOptions {
  graceMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * 审查员：不调模型，用确定性代码检查应用「跑起来怎么样」。
 * 先做静态检查，再把应用放进沙箱真实跑一遍。任何一项不过就算没通过。
 */
export async function runQa(files: Record<string, string>, options: QaOptions = {}): Promise<QaReport> {
  const checks: QaCheck[] = staticChecks(files);
  if (!checks[0].passed) return { passed: false, checks, interactive: 0 };

  const probe = await probeRuntime(files, options);
  const missingElement = /null|undefined/i.test(probe.errors[0] ?? '');
  checks.push({
    id: 'load',
    label: '加载过程没有报错',
    passed: probe.ready && probe.errors.length === 0,
    detail: !probe.ready
      ? '页面没有在规定时间内加载完成'
      : probe.errors.length > 0
        ? probe.errors[0]
        : '页面加载顺利',
    // 「读不到某个元素」多半是页面结构和脚本没对上，两边都要看
    files: probe.errors.length > 0 && missingElement ? ['index.html', 'main.js'] : undefined,
    file: probe.errors.length > 0 ? 'main.js' : undefined,
  });
  checks.push({
    id: 'content',
    label: '页面有内容',
    passed: probe.ready && probe.textLength > 0,
    detail: probe.textLength > 0 ? `页面上有 ${probe.textLength} 个字符的文字` : '页面上一片空白，什么都没显示',
    file: 'index.html',
  });
  checks.push({
    id: 'interactive',
    label: '界面可以交互',
    passed: probe.interactive >= 1,
    detail: probe.interactive > 0 ? `找到 ${probe.interactive} 个可交互元素` : '没有找到按钮、输入框这类可以操作的元素',
    files: ['index.html', 'main.js'],
  });

  return { passed: checks.every((check) => check.passed), checks, interactive: probe.interactive };
}
