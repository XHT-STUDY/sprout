import { FILE_NAMES, type FileName } from '../protocol.ts';
import { BRIDGE_SCRIPT } from './bridge.ts';

/**
 * 生成的应用不加载任何外部资源，也不能发任何网络请求：
 * 除了内联脚本和样式，其余来源一律禁止。
 */
export const PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";

/** 把 `</script` 这类会提前结束标签的写法转义掉，避免拼装时把文档截断。 */
export function escapeClosingTag(code: string, tag: 'script' | 'style'): string {
  return code.replace(new RegExp(`</${tag}`, 'gi'), (match) => `<\\${match.slice(1)}`);
}

/** 把三个文件拼成一份完整的 HTML 文档。 */
export function buildDocument(files: Record<string, string>): string {
  const html = (files['index.html'] ?? '').trim();
  const css = escapeClosingTag(files['style.css'] ?? '', 'style');
  const js = escapeClosingTag(files['main.js'] ?? '', 'script');
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`,
    `<script>${BRIDGE_SCRIPT}</script>`,
    `<style>${css}</style>`,
    '</head>',
    `<body>${html}<script>${js}</script></body>`,
    '</html>',
  ].join('\n');
}

export function isComplete(files: Record<string, string>): boolean {
  return FILE_NAMES.every((name) => (files[name] ?? '').trim().length > 0);
}

/** 去掉模型偶尔加上的思考过程和 Markdown 代码围栏。 */
export function cleanModelOutput(raw: string, target: FileName): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-zA-Z]*[ \t]*\r?\n?/, '');
    const end = text.lastIndexOf('```');
    if (end !== -1) text = text.slice(0, end);
  }
  if (target === 'index.html') {
    // 叮嘱过不要写 <body>，但偶尔还是会有：只取 body 内部
    const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(text);
    if (body) text = body[1];
  }
  return text.trim();
}
