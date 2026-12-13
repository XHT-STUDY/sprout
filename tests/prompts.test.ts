import { describe, expect, it } from 'vitest';
import { buildMessages, continuationTail, CONTINUATION_MARK, DESIGN_SYSTEM, tokenBudgetFor } from '../server/prompts.ts';
import { designSchema, type Prd, type RunRequest } from '../src/lib/protocol.ts';

const prd: Prd = {
  name: '番茄钟',
  oneLiner: '一轮 25 分钟的专注计时',
  audience: '想专注的人',
  features: ['开始、暂停、重置'],
  views: ['倒计时', '统计'],
  entities: ['剩余秒数'],
};
const design = {
  mood: '温暖、克制',
  palette: [
    { name: 'primary', hex: '#e2574c', usage: '主按钮' },
    { name: 'ink', hex: '#1f2933', usage: '正文' },
    { name: 'bg', hex: '#f6f7f9', usage: '背景' },
  ],
  fontStack: '系统无衬线字体',
  components: ['按钮'],
};
const existing = { 'index.html': '<main>旧页面</main>', 'style.css': 'a { color: red; }', 'main.js': 'console.log("旧脚本");' };

describe('各角色的提示词', () => {
  it('每个阶段都是一份系统提示加一条用户消息，并且只输出自己该输出的东西', () => {
    for (const stage of ['lead', 'pm', 'design'] as const) {
      const messages = buildMessages({ stage, request: '做一个番茄钟', project: { files: {} } });
      expect(messages[0].role).toBe('system');
      expect(messages.at(-1)?.role).toBe('user');
      expect(messages[0].content).toContain('只输出一个 JSON 对象');
    }
  });

  it('新建时，工程师能看到需求卡、设计板和已经写好的页面结构', () => {
    const body: RunRequest = {
      stage: 'engineer',
      request: '做一个番茄钟',
      project: { files: { 'index.html': '<main id="app"></main>' }, prd, design, target: 'style.css' },
    };
    const user = buildMessages(body).at(-1)?.content ?? '';
    expect(user).toContain('做一个番茄钟');
    expect(user).toContain('"name":"番茄钟"');
    expect(user).toContain('#e2574c');
    expect(user).toContain('<main id="app"></main>');
    expect(user).toContain('现在请写 style.css');
    // 写样式的时候不需要看到自己正在写的这个文件
    expect(user).not.toContain('## 现有代码');
  });

  it('修改时，工程师能看到全部现有代码，并被要求输出完整文件', () => {
    const body: RunRequest = { stage: 'engineer', request: '把按钮换成蓝色', project: { files: {}, previous: existing, target: 'main.js' } };
    const user = buildMessages(body).at(-1)?.content ?? '';
    expect(user).toContain('<main>旧页面</main>');
    expect(user).toContain('a { color: red; }');
    expect(user).toContain('console.log("旧脚本");');
    expect(user).toContain('把按钮换成蓝色');
    expect(user).toContain('输出修改后的完整 main.js');
  });

  it('提示里给出的现成代码不用代码围栏包：模型会照着样子，在输出开头也回一个围栏', () => {
    const fresh = buildMessages({
      stage: 'engineer',
      request: '做一个番茄钟',
      project: { files: { 'index.html': '<main id="app"></main>' }, prd, design, target: 'main.js' },
    });
    const edit = buildMessages({ stage: 'engineer', request: '把按钮换成蓝色', project: { files: {}, previous: existing, target: 'main.js' } });
    for (const messages of [fresh, edit]) {
      expect(messages.map((message) => message.content).join('\n')).not.toContain('```');
    }
    // 改用开始、结束两行标记，说明代码从哪里到哪里
    expect(fresh.at(-1)?.content).toContain('【index.html 开始】\n<main id="app"></main>\n【index.html 结束】');
    expect(edit.at(-1)?.content).toContain('【main.js 开始】\nconsole.log("旧脚本");\n【main.js 结束】');
  });

  it('补充说明跟在最后一条用户消息后面', () => {
    const user = buildMessages({ stage: 'lead', request: '你好', project: { files: {}, note: '上一轮的输出不合格' } }).at(-1)?.content ?? '';
    expect(user).toContain('## 补充说明\n上一轮的输出不合格');
  });

  it('按设计师提示词里的上限写出来的设计板，能通过校验', () => {
    const edge = {
      mood: '风'.repeat(20),
      palette: Array.from({ length: 5 }, (_, index) => ({ name: `color${index}`, hex: '#AABBCC', usage: '用'.repeat(20) })),
      fontStack: 'f'.repeat(100),
      components: Array.from({ length: 8 }, () => '组'.repeat(16)),
    };
    expect(designSchema.safeParse(edge).success).toBe(true);
    expect(DESIGN_SYSTEM).toContain('fontStack 只用系统字体');
    expect(DESIGN_SYSTEM).toContain('不超过 100 个字符');
    expect(DESIGN_SYSTEM).toContain('每项不超过 16 个字');
  });

  it('输出预算：工程师用配置值，其余角色是固定的较小值', () => {
    expect(tokenBudgetFor('engineer', 2500)).toBe(2500);
    expect(tokenBudgetFor('lead', 2500)).toBeLessThan(2500);
    expect(tokenBudgetFor('pm', 2500)).toBeLessThan(2500);
    expect(tokenBudgetFor('design', 2500)).toBeLessThan(2500);
  });
});

describe('续写时带上的结尾', () => {
  it('结尾的换行和缩进原样保留，模型才知道停在哪里', () => {
    expect(continuationTail('a {\n  color: red;\n}\n  ')).toBe('a {\n  color: red;\n}\n  ');
    expect(continuationTail('const a = 1;\n')).toBe('const a = 1;\n');
  });

  it('只带最后 60 行', () => {
    const text = Array.from({ length: 100 }, (_, index) => `line ${index}`).join('\n');
    const tail = continuationTail(text);
    expect(tail.split('\n')).toHaveLength(60);
    expect(tail.startsWith('line 40')).toBe(true);
  });

  it('续写请求以这一截结尾，后面不再跟任何东西，也不用代码围栏包起来', () => {
    const user = buildMessages({
      stage: 'engineer',
      request: '做一个番茄钟',
      project: { files: {}, target: 'main.js', prefix: 'const a = 1;\n  ', note: '领队的简报' },
    }).at(-1)?.content;
    expect(user?.endsWith(`${CONTINUATION_MARK}\nconst a = 1;\n  `)).toBe(true);
    // 补充说明要放在这一截前面：跟在后面的话，模型会接着说明往下写
    expect(user?.indexOf('## 补充说明\n领队的简报')).toBeLessThan(user?.indexOf(CONTINUATION_MARK) ?? 0);
    expect(user).toContain('不要代码围栏');
    expect(user).not.toContain('```\nconst a = 1;');
  });
});
