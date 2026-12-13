import { describe, expect, it } from 'vitest';
import { MAX_REPAIRS, planRepair } from '../src/lib/repair.ts';
import type { QaCheck, QaReport } from '../src/lib/protocol.ts';

const check = (id: string, extra: Partial<QaCheck> = {}): QaCheck => ({ id, label: `检查 ${id}`, passed: false, detail: `${id} 的详情`, ...extra });
const report = (checks: QaCheck[]): QaReport => ({ passed: false, checks, interactive: 0 });

describe('审查没通过之后', () => {
  it('问题指向哪个文件就修哪个，每一项没过的检查都写进给工程师的说明里', () => {
    const plan = planRepair(
      report([
        check('load', { file: 'main.js', files: ['index.html', 'main.js'] }),
        check('interactive', { files: ['index.html', 'main.js'] }),
      ]),
      1,
    );
    expect(plan?.targets).toEqual(['index.html', 'main.js']);
    expect(plan?.note).toContain('发现 2 个问题');
    expect(plan?.note).toContain('- 检查 load：load 的详情');
    expect(plan?.note).toContain('其它部分保持原样');
  });

  it('检查没指出文件时先修脚本；第二次还没好就三个文件一起改，并提醒它更彻底地排查', () => {
    expect(planRepair(report([check('content', { file: 'index.html' })]), 1)?.targets).toEqual(['index.html']);
    const second = planRepair(report([check('load')]), 2);
    expect(second?.targets).toEqual(['index.html', 'style.css', 'main.js']);
    expect(second?.note).toContain('上一轮修复后问题还在');
  });

  it('修够两轮就不再修', () => {
    expect(planRepair(report([check('load')]), MAX_REPAIRS)).toBeDefined();
    expect(planRepair(report([check('load')]), MAX_REPAIRS + 1)).toBeUndefined();
  });
});
