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

/** 一整行只有代码围栏，后面可能还带着语言名或文件名 */
const FENCE_LINE = /^[ \t]*```[^\n]*$/;
/** 一段的开头那一行：文件名或一句说明粘在围栏前面，围栏后面再没有别的内容，比如 main.js```js */
const LEADING_FENCE = /^[ \t]*[^\n`]{0,60}```[A-Za-z0-9+#-]{0,20}[ \t]*(?:\r?\n|$)/;
/**
 * 一段的开头是一句说明（好的，以下是 main.js：），空几行之后才是围栏。
 * 说明里不会有等号、括号、分号这些代码里到处都是的字符，免得把正常的第一行代码当成说明删掉。
 */
const LEADING_CAPTION = /^[ \t]*[^=;{}()[\]<>"'`\\\n]{1,60}[ \t]*\r?\n(?:[ \t]*\r?\n)*(?=[ \t]*```)/;
/**
 * 一段的开头单独一行文件名，后面没有别的代码，或者没有围栏：这是代码块的标题，不是代码。
 * 只回了一个 main.js 的那种输出（七个字符，别的什么都没有）也在这里变成空的
 */
const LEADING_NAME = new RegExp(`^[ \\t]*(?:${FILE_NAMES.map((name) => name.replaceAll('.', '\\.')).join('|')})[ \\t]*(?:\\r?\\n|$)`);
/** 一段的开头照着提示里的样子，回了一行【index.html 开始】这样的标记 */
const LEADING_MARK = /^[ \t]*【[^【】\n]{0,40}】[ \t]*\r?\n?/;

/**
 * 去掉代码围栏。叮嘱过「输出就是文件内容本身」，模型偶尔还是会加上 Markdown 围栏；
 * 让它续写的时候更明显：每一段的开头都会来一行 ```js、```main.js。
 * 除了开头和结尾，接在文件中间的也要去掉，不然脚本就有语法错误。
 *
 * 文件结尾的换行和空格原样保留：续写时模型要靠它们判断上一行写完没有。
 */
export function stripFenceLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !FENCE_LINE.test(line))
    .join('\n')
    // 围栏紧跟在代码后面、没有另起一行
    .replace(/```\s*$/, '');
}

/**
 * 新写的一段的开头。模型偶尔把这一段当成 Markdown 里的代码块来写：
 * 文件名或一句说明粘在围栏前面（main.js```js），或者占一行、空一行再接围栏，有时只有文件名没有围栏。
 * 围栏前面的那三个反引号会开一个合不上的模板字符串；单独一行 main.js 语法上没错，
 * 一运行就是 main is not defined，整个脚本都跑不起来。
 *
 * 只看最前面的一两行，并且要求围栏后面没有别的内容：代码里的反引号几乎不会这样出现。
 */
export function stripSegmentOpening(segment: string): string {
  return segment.replace(LEADING_CAPTION, '').replace(LEADING_FENCE, '').replace(LEADING_NAME, '').replace(LEADING_MARK, '');
}

/** 把新写的一段接在已写内容后面，顺带清掉其中的代码围栏。 */
export function appendSegment(prefix: string, segment: string): string {
  return stripFenceLines(prefix + stripSegmentOpening(segment));
}

export function cleanModelOutput(raw: string, target: FileName): string {
  let text = stripFenceLines(stripSegmentOpening(raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim())).trim();
  if (target === 'index.html') {
    // 叮嘱过不要写 <body>，但偶尔还是会有：只取 body 内部
    const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(text);
    if (body) text = body[1];
  }
  return text.trim();
}
