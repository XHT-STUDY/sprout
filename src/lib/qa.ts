import { probeRuntime } from './runtime/probe.ts';
import type { FileName, QaCheck, QaReport } from './protocol.ts';

export interface QaOptions {
  graceMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * 审查员：不调模型，用确定性代码检查应用「跑起来怎么样」。
 * 返回一份逐项的检查清单，任何一项不过就算没通过。
 */
export async function runQa(files: Record<string, string>, options: QaOptions = {}): Promise<QaReport> {
  const checks: QaCheck[] = [];

  const syntax = checkSyntax(files);
  checks.push(syntax);

  if (!syntax.passed) {
    // 脚本本身就不合法，没必要再跑一遍
    return { passed: false, checks, interactive: 0 };
  }

  const probe = await probeRuntime(files, options);
  checks.push({
    id: 'load',
    label: '加载过程没有报错',
    passed: probe.ready && probe.errors.length === 0,
    detail: !probe.ready
      ? '页面没有在规定时间内加载完成'
      : probe.errors.length > 0
        ? probe.errors[0]
        : '页面加载顺利',
  });
  checks.push({
    id: 'interactive',
    label: '界面可以交互',
    passed: probe.interactive >= 1,
    detail: probe.interactive > 0 ? `找到 ${probe.interactive} 个可交互元素` : '没有找到按钮、输入框这类可以操作的元素',
  });

  return { passed: checks.every((check) => check.passed), checks, interactive: probe.interactive };
}

function checkSyntax(files: Record<string, string>): QaCheck {
  const script = files['main.js'] ?? '';
  const missing = (['index.html', 'style.css', 'main.js'] as FileName[]).filter((name) => !(files[name] ?? '').trim());
  if (missing.length > 0) {
    return { id: 'syntax', label: '文件齐全、语法正确', passed: false, detail: `${missing.join('、')} 没有内容` };
  }
  try {
    // 只做语法检查，不会真的执行
    new Function(script);
    return { id: 'syntax', label: '文件齐全、语法正确', passed: true, detail: 'main.js 可以正常解析' };
  } catch (err) {
    return { id: 'syntax', label: '文件齐全、语法正确', passed: false, detail: `main.js：${(err as Error).message}` };
  }
}
