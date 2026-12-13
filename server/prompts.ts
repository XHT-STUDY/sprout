import type { ChatMessage } from './llm.ts';
import { FILE_NAMES, type FileName, type RunRequest } from '../src/lib/protocol.ts';

/**
 * 每个角色一份系统提示。约定：
 * - 领队、产品经理、设计师只输出一个 JSON 对象；
 * - 工程师的输出就是文件内容本身。
 * 这样只用「流式文本」这一项能力，不依赖任何厂商的工具调用或结构化输出。
 */

const JSON_ONLY =
  '只输出一个 JSON 对象，不要任何解释、前后缀或 Markdown 代码围栏。字符串里要引用词语时用「」，不要写英文双引号。';

export const LEAD_SYSTEM = `你是一个 AI 团队的领队。用户说一句话，你把它变成一份清晰的简报，并决定让团队的哪些成员来做。
${JSON_ONLY}
格式：
{"intent":"create 或 modify 或 answer","title":"应用名","brief":"简报","steps":["pm","design","engineer"],"files":["style.css"],"answer":"可选"}

规则：
- 项目里还没有代码：intent 为 create，title 起一个不超过 10 个字的应用名，steps 固定为 ["pm","design","engineer"]。
- 项目里已有代码，用户要修改、增加或删除功能：intent 为 modify，steps 固定为 ["engineer"]，并在 files 里列出需要改动的文件。只改颜色、间距这类样式问题就只填 ["style.css"]；增加了或去掉了页面元素，通常 index.html 和 main.js 都要改；拿不准就把三个文件都填上。title 沿用项目现有的名字。
- 用户只是提问、闲聊，或想了解这个应用：intent 为 answer，steps 为 []，把回答写进 answer（200 字以内，直接回答用户）。
- brief：60 字以内，说清楚要做什么、给谁用、最关键的一点是什么。用第三人称陈述，不要复述客套话。
- 不要发明用户没有要求的功能；用户没说清的地方，按最常见的情况理解，并在 brief 里写明你的理解。`;

export const PM_SYSTEM = `你是一个 AI 团队的产品经理。根据用户的需求和领队的简报写一张需求卡，交给设计师和工程师。
${JSON_ONLY}
格式：
{"name":"产品名","oneLiner":"一句话定位，30 字以内","audience":"给谁用","features":["功能点"],"views":["页面或区域"],"entities":["涉及的数据或对象"]}

要求：
- features 写 3 到 5 条，每条 25 字以内，要具体、做出来能验证。
- views 列出页面上要有的区域，entities 列出需要管理的数据。
- 不要超出用户的需求范围。`;

export const DESIGN_SYSTEM = `你是一个 AI 团队的设计师。根据需求卡给出视觉方案，工程师会照着它写样式。
${JSON_ONLY}
格式：
{"mood":"风格关键词","palette":[{"name":"primary","hex":"#RRGGBB","usage":"用途"}],"fontStack":"字体方案","components":["组件"]}

要求：
- mood 不超过 20 个字。
- palette 给 3 到 5 个颜色，hex 必须是 6 位十六进制。要搭配和谐，并且和应用用途的气质相符；避开千篇一律的蓝紫渐变。name 用一个英文单词，usage 说明这种颜色用在哪里，不超过 20 个字；正文和背景的对比要足够清晰。
- fontStack 只用系统字体，一句话写明字体栈，以及标题和正文各用什么字重，总共不超过 100 个字符。
- components 列出页面上需要的组件，只写名称，每项不超过 16 个字，最多 8 个，不要解释。`;

export const ENGINEER_SYSTEM = `你是一名资深前端工程师，在一个 AI 团队里负责把需求写成可以直接在浏览器里运行的单页应用。你写出的应用要做到：能跑、好用、好看。

## 交付约定
项目只有三个文件，每次只需要写其中一个：
- index.html：只写 body 内部的页面结构。不要 <html>、<head>、<body> 标签，不要 <script> 和 <style>，不要引用任何外部资源。
- style.css：全部样式。
- main.js：全部交互逻辑，原生 JavaScript。

## 硬性约束
- 只用原生 HTML、CSS、JavaScript。不用框架、库、CDN、网络字体、网络图片。图标用内联 SVG 或 emoji。
- 不使用 localStorage、cookie、fetch。状态只放在内存里。
- 界面语言和用户需求保持一致。
- 你的输出就是文件内容本身：不要解释，不要 Markdown 代码围栏，不要以「好的」「以下是」这类话开头。
- 单个文件不超过 120 行。

## 质量标准
- index.html：语义化标签，结构清晰；每个需要交互的元素都有 id 或 class，方便 main.js 获取；有页面标题、主内容区和必要的空状态提示。
- style.css：现代、克制、精致。用 CSS 变量管理颜色、圆角、间距；视觉层级清晰，留白合理；可点击元素有 hover 和过渡效果；内容容器居中，最大宽度约 1080px；用媒体查询适配 600px 以下的窄屏。
- main.js：集中获取 DOM 元素；功能完整，所有按钮和输入框都接上行为；处理好边界情况，任何时候都不抛异常。`;

const FILE_GUIDANCE: Record<FileName, string> = {
  'index.html': '只写 body 内部的页面结构：语义化标签；每个需要交互的元素都有 id 或 class；包含页面标题、主内容区和必要的空状态提示。',
  'style.css': '写出全部样式：用 CSS 变量管理颜色、圆角、间距；视觉层级清晰、留白合理；可点击元素有 hover 和过渡；内容容器居中（最大宽度约 1080px）；带窄屏适配。',
  'main.js': '写出全部交互逻辑：集中获取 DOM 元素；所有按钮和输入框都接上行为；处理好边界情况，任何时候都不抛异常。数组里默认选哪一项用 length 算出来，不要写死下标。',
};

/** 续写时只带已写内容的最后一截，省 token。 */
const CONTINUATION_TAIL_LINES = 60;
const CONTINUATION_TAIL_CHARS = 2500;

/**
 * 提示里给出一份现成的代码时，不用代码围栏包起来：模型会照着样子，在输出开头也回一个围栏，
 * 有时还把文件名粘在围栏前面（main.js```js）。改用一行标记说明从哪里开始、到哪里结束。
 */
function quoted(name: string, content: string): string {
  return `【${name} 开始】\n${content.trim()}\n【${name} 结束】\n`;
}

function withNote(messages: ChatMessage[], note?: string): ChatMessage[] {
  if (!note) return messages;
  const last = messages.at(-1);
  if (!last) return messages;
  return [...messages.slice(0, -1), { role: 'user', content: `${last.content}\n\n## 补充说明\n${note}` }];
}

export function continuationTail(prefix: string): string {
  // 结尾原样保留（包括换行和缩进）：模型要靠它判断是停在一行末尾，还是停在半行
  const tail = prefix.split('\n').slice(-CONTINUATION_TAIL_LINES).join('\n');
  return tail.length > CONTINUATION_TAIL_CHARS ? tail.slice(-CONTINUATION_TAIL_CHARS) : tail;
}

/** 各阶段单次请求的输出预算（tokens）。工程师的预算由配置决定。 */
export function tokenBudgetFor(stage: RunRequest['stage'], engineerBudget: number): number {
  switch (stage) {
    case 'lead':
      return 600;
    case 'pm':
      return 800;
    case 'design':
      return 700;
    default:
      return engineerBudget;
  }
}

export function buildMessages(body: RunRequest): ChatMessage[] {
  switch (body.stage) {
    case 'lead':
      return withNote(leadMessages(body), body.project.note);
    case 'pm':
      return withNote(pmMessages(body), body.project.note);
    case 'design':
      return withNote(designMessages(body), body.project.note);
    default:
      // 续写请求的补充说明在工程师的提示里已经放在已写内容前面；跟在后面的话，模型会接着说明往下写
      return body.project.prefix && body.project.prefix.trim().length > 0
        ? engineerMessages(body)
        : withNote(engineerMessages(body), body.project.note);
  }
}

function headOf(html: string, lines: number): string {
  return html.trim().split('\n').slice(0, lines).join('\n');
}

function leadMessages(body: RunRequest): ChatMessage[] {
  const { project } = body;
  const fileCount = FILE_NAMES.filter((name) => project.files[name]).length;
  const parts = [
    '## 项目现状',
    `- 名称：${project.title || '（还没有名字）'}`,
    `- 代码：${fileCount > 0 ? `已有 ${fileCount} 个文件` : '还没有任何代码'}`,
  ];
  if (project.files['index.html']) {
    parts.push(`## 现有页面结构（index.html 开头部分）\n\`\`\`html\n${headOf(project.files['index.html'], 50)}\n\`\`\``);
  }
  parts.push(`## 用户说\n${body.request}`);
  return [
    { role: 'system', content: LEAD_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

function pmMessages(body: RunRequest): ChatMessage[] {
  return [
    { role: 'system', content: PM_SYSTEM },
    { role: 'user', content: `## 用户的需求\n${body.request}\n\n请据此写出需求卡。` },
  ];
}

function designMessages(body: RunRequest): ChatMessage[] {
  return [
    { role: 'system', content: DESIGN_SYSTEM },
    {
      role: 'user',
      content: [
        `## 用户的需求\n${body.request}`,
        body.project.prd ? `## 需求卡\n${JSON.stringify(body.project.prd)}` : '',
        '请据此给出视觉方案。',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];
}

/** 续写请求里，紧挨在已写内容前面的那一行标记 */
export const CONTINUATION_MARK = '【已写内容的最后一截】';

/**
 * 续写请求。已写内容的最后一截放在整条消息的最末尾，后面不再跟任何东西，模型接着它往下写最自然。
 * 以前用代码围栏把它包起来，模型会照着样子在每段续写的开头也回一个围栏。
 */
function continuationMessages(body: RunRequest): ChatMessage[] {
  const target = body.project.target as FileName;
  return [
    { role: 'system', content: ENGINEER_SYSTEM },
    {
      role: 'user',
      content: [
        `## 用户需求\n${body.request}`,
        `## 接着写 ${target}`,
        '这个文件前面已经写好了，下面给出它的最后一截，原样给出，可能停在一行中间。请紧接着这一截往下写，只输出接下来的文件内容。',
        '不要重复已有内容，不要任何说明，不要代码围栏，也不要文件名。如果这一截结束在一行的末尾，就从下一行开始写，不要以空行开头。',
        body.project.note ? `## 补充说明\n${body.project.note}` : '',
        CONTINUATION_MARK,
        continuationTail(body.project.prefix ?? ''),
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];
}

function engineerMessages(body: RunRequest): ChatMessage[] {
  if (body.project.prefix && body.project.prefix.trim().length > 0) return continuationMessages(body);

  const { project } = body;
  const target = project.target as FileName;
  const previous = project.previous ?? {};
  const isEdit = FILE_NAMES.some((name) => previous[name]);
  const parts: string[] = [];

  parts.push(`## 用户需求\n${body.request}\n`);

  if (!isEdit) {
    // 新建：按需求卡 → 设计板 → 已写好的页面结构 的顺序给上下文
    if (project.prd) parts.push(`## 需求卡\n${JSON.stringify(project.prd)}\n`);
    if (project.design) {
      parts.push(
        `## 设计板\n把色板写成 CSS 变量，颜色、圆角、间距都从变量里取。\n${JSON.stringify(project.design)}\n`,
      );
    }
    if (target !== 'index.html' && project.files['index.html']) {
      parts.push(`## 本次已经写好的 index.html\n${quoted('index.html', project.files['index.html'])}`);
    }
  } else {
    // 修改：给出全部现有代码，让它知道整个应用长什么样
    parts.push('## 现有代码\n');
    for (const name of FILE_NAMES) {
      if (previous[name]) parts.push(quoted(name, previous[name]));
    }
    // 本次运行里已经改好的文件以新版本为准
    for (const name of FILE_NAMES) {
      if (project.files[name] && name !== target) parts.push(`## 本次已经改好的 ${name}（以此为准）\n${quoted(name, project.files[name])}`);
    }
    parts.push(
      `## 修改要求\n按用户需求修改。只改动需要改的地方，其它部分保持原样；输出修改后的完整 ${target}，不要省略任何内容。\n`,
    );
  }

  parts.push(`## 现在请写 ${target}\n${FILE_GUIDANCE[target]}\n单个文件不超过 120 行。直接输出文件内容，从第一行代码开始。`);
  return [
    { role: 'system', content: ENGINEER_SYSTEM },
    { role: 'user', content: parts.join('\n') },
  ];
}
