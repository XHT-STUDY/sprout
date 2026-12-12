import { describe, expect, it } from 'vitest';
import { staticChecks } from '../src/lib/qa-static.ts';
import { buildSampleProject } from '../src/lib/sample.ts';

describe('内置示例', () => {
  it('是一次完整、审查通过的运行', () => {
    const project = buildSampleProject(1_000_000);
    expect(project.runs).toHaveLength(1);

    const run = project.runs[0];
    expect(run.status).toBe('done');
    expect(run.steps.map((step) => step.stage)).toEqual(['lead', 'pm', 'design', 'engineer', 'engineer', 'engineer', 'qa']);
    expect(run.steps.every((step) => step.status === 'done')).toBe(true);
    expect(run.steps.at(-1)?.artifact?.qa?.passed).toBe(true);
    expect(run.versionId).toBe(project.versions[0]?.id);
    expect(project.versions[0]?.files).toEqual(project.files);
  });

  it('三个文件现在仍然过得了静态检查', () => {
    const project = buildSampleProject(1_000_000);
    expect(staticChecks(project.files).every((check) => check.passed)).toBe(true);
  });

  it('带着需求卡和设计板', () => {
    const project = buildSampleProject(1_000_000);
    expect(project.prd?.features.length).toBeGreaterThanOrEqual(3);
    expect(project.design?.palette.length).toBeGreaterThanOrEqual(3);
  });

  it('每一步的时间都落在这一次运行之内，并且前后相接', () => {
    const run = buildSampleProject(1_000_000).runs[0];
    for (const [index, step] of run.steps.entries()) {
      expect(step.startedAt).toBeGreaterThanOrEqual(run.startedAt);
      expect(step.endedAt).toBeGreaterThanOrEqual(step.startedAt ?? 0);
      expect(step.endedAt).toBeLessThanOrEqual(run.endedAt ?? 0);
      if (index > 0) expect(step.startedAt).toBeGreaterThanOrEqual(run.steps[index - 1]?.endedAt ?? 0);
    }
  });
});
