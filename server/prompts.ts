import type { ChatMessage } from './llm.ts';
import { FILE_NAMES, type FileName, type RunRequest } from '../src/lib/protocol.ts';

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
  'main.js': '写出全部交互逻辑：集中获取 DOM 元素；所有按钮和输入框都接上行为；处理好边界情况，任何时候都不抛异常。',
};

/** 续写时只带已写内容的最后一截，省 token。 */
const CONTINUATION_TAIL_LINES = 60;
const CONTINUATION_TAIL_CHARS = 2500;

function fenced(name: string, content: string): string {
  return `### ${name}\n\`\`\`\n${content.trim()}\n\`\`\`\n`;
}

export function continuationTail(prefix: string): string {
  const lines = prefix.trimEnd().split('\n');
  const tail = lines.slice(-CONTINUATION_TAIL_LINES).join('\n');
  return tail.length > CONTINUATION_TAIL_CHARS ? tail.slice(-CONTINUATION_TAIL_CHARS) : tail;
}

function continuationMessages(body: RunRequest): ChatMessage[] {
  return [
    { role: 'system', content: ENGINEER_SYSTEM },
    {
      role: 'user',
      content: [
        `## 用户需求\n${body.request}\n`,
        `## 接着写 ${body.project.target}`,
        '这个文件已经写了一部分。下面是已写内容的结尾，请从中断处紧接着继续写，不要重复已有内容，不要加任何说明。',
        '```',
        continuationTail(body.project.prefix ?? ''),
        '```',
      ].join('\n'),
    },
  ];
}

export function engineerMessages(body: RunRequest): ChatMessage[] {
  if (body.project.prefix && body.project.prefix.trim().length > 0) return continuationMessages(body);

  const { project } = body;
  const target = project.target;
  const parts: string[] = [];

  if (project.prd) parts.push(`## 需求卡\n${JSON.stringify(project.prd)}\n`);
  if (project.design) parts.push(`## 设计板\n${JSON.stringify(project.design)}\n`);
  parts.push(`## 用户需求\n${body.request}\n`);

  const previous = project.previous ?? {};
  if (previous[target]) {
    parts.push(
      `## 现有的 ${target}\n这是项目里已有的版本。请在此基础上按用户需求修改，输出修改后的完整文件。\n${fenced(target, previous[target])}`,
    );
  }

  // 写样式和逻辑时带上页面结构，保证选择器对得上
  if (target !== 'index.html' && project.files['index.html']) {
    parts.push(`## 本次已经写好的 index.html\n${fenced('index.html', project.files['index.html'])}`);
  }

  parts.push(`## 现在请写 ${target}\n${FILE_GUIDANCE[target]}\n单个文件不超过 120 行。直接输出文件内容。`);
  return [
    { role: 'system', content: ENGINEER_SYSTEM },
    { role: 'user', content: parts.join('\n') },
  ];
}

export const ENGINEER_FILE_ORDER: FileName[] = [...FILE_NAMES];
