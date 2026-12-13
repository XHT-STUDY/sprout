import { FILE_NAMES, type FileName, type QaReport } from './protocol.ts';

/** 审查没通过时，最多让工程师修几轮 */
export const MAX_REPAIRS = 2;

/**
 * 审查没通过：定下这一轮让工程师修哪几个文件，以及怎么把问题告诉他。
 * 算上这一次，没通过的次数超过了上限就不再修，把现状留给用户。
 *
 * 运行编排（run.ts）和冒烟脚本都用它，两边修出来的结果才是一样的。
 */
export function planRepair(report: QaReport, failedRounds: number): { targets: FileName[]; note: string } | undefined {
  if (failedRounds > MAX_REPAIRS) return undefined;

  const failed = report.checks.filter((check) => !check.passed);
  // 每一项没过的检查都指出了问题多半在哪个文件，只让工程师改那几个；第二轮还没好就三个文件一起改
  const suspects = new Set(failed.flatMap((check) => [...(check.files ?? []), ...(check.file ? [check.file] : [])]));
  const named = FILE_NAMES.filter((name) => suspects.has(name));
  const targets: FileName[] = failedRounds >= MAX_REPAIRS ? [...FILE_NAMES] : named.length > 0 ? named : ['main.js'];
  const note = [
    `审查员把应用实际跑了一遍，发现 ${failed.length} 个问题：`,
    ...failed.map((check) => `- ${check.label}：${check.detail}`),
    failedRounds > 1 ? '上一轮修复后问题还在，请更彻底地排查，尤其是页面结构和脚本有没有对不上。' : '',
    '请修复这些问题，只改动需要改的地方，其它部分保持原样。',
  ]
    .filter(Boolean)
    .join('\n');
  return { targets, note };
}
