/**
 * 假模型自测。
 * 它只会几个写好的应用：每个都得真的能过审查。
 * 再用产品里真实的提示词把「从头做一个、追加修改、审查后修复」离线走一遍：
 * 每一步都要认得出是哪个应用，分段续写之后要和一口气写完的一字不差。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildMessages } from '../server/prompts.ts';
import { parseJson } from '../src/lib/json.ts';
import {
  designSchema,
  EXAMPLE_PROMPTS,
  FILE_NAMES,
  leadPlanSchema,
  prdSchema,
  type Design,
  type FileName,
  type LeadPlan,
  type Prd,
  type RunRequest,
} from '../src/lib/protocol.ts';
import { staticChecks } from '../src/lib/qa-static.ts';
import { allPicked, appFor, COMMENT, mockReply, REPAIR_COMMENT, resetMockState, titleFromRequest } from '../scripts/mock-apps.ts';

/** 产品里真实的那份提示词发给假模型，拿回它的回答 */
const reply = (body: RunRequest): string => mockReply(buildMessages(body)).output;

/** 把回答当成 JSON 取出来，取不出来就直接报错 */
function jsonOf(text: string): unknown {
  const parsed = parseJson(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

interface Draft {
  title: string;
  prd?: Prd;
  design?: Design;
  files: Record<string, string>;
}

/**
 * 工程师写一个文件。和线上的小步请求一样：每次带着已写的内容去续写，
 * 这里每次只留下 step 个字符，其余的留到下一次，断点可能落在一行中间。
 */
function write(request: string, project: RunRequest['project'], target: FileName, step: number): string {
  let text = '';
  for (let round = 0; round < 300; round += 1) {
    const rest = reply({ stage: 'engineer', request, project: { ...project, target, prefix: text || undefined } });
    const chunk = rest.slice(0, step);
    text += chunk;
    if (chunk.length < step) return text;
  }
  throw new Error(`${target} 写了很久都没写完`);
}

/** 照产品里的编排走一遍：领队定计划，产品经理和设计师出产物，工程师逐个写文件。 */
function generate(message: string, project: Draft, step = 230): Draft & { plan: LeadPlan } {
  const plan = leadPlanSchema.parse(jsonOf(reply({ stage: 'lead', request: message, project })));
  if (plan.intent === 'answer') return { plan, title: plan.title, prd: project.prd, design: project.design, files: project.files };

  const context = { title: plan.title, files: project.files };
  const prd = plan.steps.includes('pm')
    ? prdSchema.parse(jsonOf(reply({ stage: 'pm', request: message, project: { ...context, note: plan.brief } })))
    : project.prd;
  const design = plan.steps.includes('design')
    ? designSchema.parse(jsonOf(reply({ stage: 'design', request: message, project: { ...context, prd, note: plan.brief } })))
    : project.design;

  // 本次运行里已经写好的文件。追加修改时，旧的版本通过 previous 给出
  const written: Record<string, string> = {};
  for (const target of plan.files ?? FILE_NAMES) {
    written[target] = write(
      message,
      { title: plan.title, prd, design, files: written, previous: plan.intent === 'modify' ? project.files : undefined, note: plan.brief },
      target,
      step,
    );
  }
  return { plan, title: plan.title, prd, design, files: { ...project.files, ...written } };
}

const NEW_PROJECT: Draft = { title: '', files: {} };
const filesOf = (picked: ReturnType<typeof appFor>) => picked.app.files(picked.title);

describe('挑哪个应用', () => {
  beforeEach(resetMockState);

  it('六个示例：三个有现成的应用，其余的得到一个标题取自需求的介绍页', () => {
    const picked = EXAMPLE_PROMPTS.map((item) => appFor('', item.prompt));
    expect(picked.map((item) => [item.app.prd.name, item.title])).toEqual([
      ['番茄钟', '番茄钟'],
      ['待办清单', '待办清单'],
      ['介绍页', '4×4 的记忆翻牌游戏'],
      ['介绍页', '记账仪表盘'],
      ['介绍页', '落地页'],
      ['贪吃蛇', '贪吃蛇'],
    ]);
  });

  it('标题取到第一个标点为止，演示用的标记不算', () => {
    expect(titleFromRequest('做一个记账仪表盘：用示例数据展示本月的收入和支出')).toBe('记账仪表盘');
    expect(titleFromRequest('我想要一个读书笔记的小工具')).toBe('我想要一个读书笔记的小工具');
    expect(titleFromRequest('做一个待办清单 [坏脚本]：能添加、勾选')).toBe('待办清单');
    expect(titleFromRequest('   ')).toBe('新应用');
  });
});

describe('写好的应用本身', () => {
  for (const { app, title } of allPicked()) {
    it(`${app.prd.name}：三个文件齐全，过得了静态审查`, () => {
      expect(staticChecks(app.files(title)).filter((check) => !check.passed).map((check) => check.detail)).toEqual([]);
    });
  }

  it('需求里有引号、尖括号：介绍页的标题会被转义，页面结构不会被破坏', () => {
    const picked = appFor('', '做一个带"引号"和<尖括号>的想法');
    expect(picked.title).toBe('带"引号"和<尖括号>的想法');
    expect(picked.app.files(picked.title)['index.html']).toContain('<h1>带&quot;引号&quot;和&lt;尖括号&gt;的想法</h1>');
  });
});

describe('用真实的提示词走一遍', () => {
  beforeEach(resetMockState);

  for (const [index, example] of EXAMPLE_PROMPTS.entries()) {
    it(`示例「${example.title}」：从头做一个，再追加一次修改，都回到同一个应用`, () => {
      const expected = filesOf(appFor('', example.prompt));
      // 每个示例用不同的分段长度，让断点落在不同的位置
      const first = generate(example.prompt, NEW_PROJECT, 160 + index * 45);
      expect(first.plan.intent).toBe('create');
      // 领队写的名字会成为项目名，后面每次请求都带着它
      expect(first.plan.title).toBe(appFor('', example.prompt).title);
      for (const name of FILE_NAMES) expect(first.files[name]).toBe(expected[name]);
      expect(staticChecks(first.files).filter((check) => !check.passed)).toEqual([]);

      const second = generate('把主按钮换成蓝色', first);
      expect(second.plan).toMatchObject({ intent: 'modify', files: ['index.html', 'main.js'] });
      expect(second.files['style.css']).toBe(expected['style.css']);
      expect(second.files['index.html']).toBe(`${COMMENT['index.html']}${expected['index.html']}`);
      expect(second.files['main.js']).toBe(`${COMMENT['main.js']}${expected['main.js']}`);
    });
  }

  it('自己输入、对不上现成应用的想法：得到一个介绍页，改它还是这一页', () => {
    const idea = '我想要一个记录每天喝了几杯水的小工具';
    const expected = filesOf(appFor('', idea));
    const first = generate(idea, NEW_PROJECT);
    expect(first.plan.title).toBe(idea);
    expect(first.files['index.html']).toBe(expected['index.html']);

    const third = generate('把配色换成蓝色', generate('把标题写得更短一些', first));
    expect(third.plan.files).toEqual(['style.css']);
    expect(third.files['style.css']).toBe(`${COMMENT['style.css']}${expected['style.css']}`);
  });

  it('只是提问：领队直接回答，不派活', () => {
    const pomodoro = filesOf(appFor('', '做一个番茄钟'));
    const plan = generate('这个应用是做什么的？', { title: '番茄钟', files: pomodoro }).plan;
    expect(plan).toMatchObject({ intent: 'answer', steps: [] });
    expect(plan.answer).toContain('番茄钟');
  });

  it('新建的空项目里直接提问：没有代码，按项目名认出是哪个应用', () => {
    const plan = generate('这是什么？能做什么', { title: '待办清单', files: {} }).plan;
    expect(plan).toMatchObject({ intent: 'answer' });
    expect(plan.answer).toContain('待办清单');
  });

  it('[重试演示]：每个角色第一次给出残缺的 JSON，被指出来之后才给好的', () => {
    const request = '做一个贪吃蛇 [重试演示]';
    const project = { title: '', files: {} };
    const first = reply({ stage: 'lead', request, project });
    expect(parseJson(first).ok).toBe(false);
    const second = reply({ stage: 'lead', request, project: { ...project, note: '上一次的输出不合格（不是合法的 JSON），请严格按约定的格式重新输出。' } });
    expect(leadPlanSchema.parse(jsonOf(second))).toMatchObject({ intent: 'create', title: '贪吃蛇' });
  });

  it('[坏脚本]：脚本一加载就报错；审查之后重写的脚本开头换成修复说明', () => {
    const request = '做一个番茄钟 [坏脚本]';
    const built = generate(request, NEW_PROJECT);
    expect(built.files['main.js']).toContain("document.getElementById('does-not-exist')");

    const repaired = reply({
      stage: 'engineer',
      request,
      project: {
        title: built.plan.title,
        prd: built.prd,
        design: built.design,
        files: built.files,
        target: 'main.js',
        previous: built.files,
        errors: ['Uncaught TypeError: Cannot read properties of null'],
        note: '审查员把应用实际跑了一遍，发现 1 个问题：\n- 页面加载时报错',
      },
    });
    expect(repaired).toBe(`${REPAIR_COMMENT['main.js']}${filesOf(appFor('', '做一个番茄钟'))['main.js']}`);
  });
});
