import { describe, expect, it } from 'vitest';
import { appendSegment, buildDocument, cleanModelOutput, escapeClosingTag, isComplete, PREVIEW_CSP, stripFenceLines } from '../src/lib/runtime/assemble.ts';

const files = { 'index.html': '<main>你好</main>', 'style.css': 'main{color:red}', 'main.js': 'console.log(1)' };

describe('把三个文件拼成一份文档', () => {
  it('三个文件都在，并且带着严格的内容安全策略', () => {
    const doc = buildDocument(files);
    expect(doc).toContain('<body><main>你好</main>');
    expect(doc).toContain('<style>main{color:red}</style>');
    expect(doc).toContain(`<script>console.log(1)</script>`);
    expect(doc).toContain(PREVIEW_CSP);
    // 应用不能发任何网络请求，也不能加载外部资源
    expect(PREVIEW_CSP).toContain("connect-src 'none'");
    expect(PREVIEW_CSP).toContain("default-src 'none'");
  });

  it('脚本或样式里出现结束标签，不会把文档提前截断', () => {
    const doc = buildDocument({ ...files, 'main.js': 'const s = "</script>";', 'style.css': 'a::after{content:"</style>"}' });
    // 只有桥接脚本和应用脚本各自的那一个
    expect(doc.match(/<\/script>/g)).toHaveLength(2);
    expect(doc.match(/<\/style>/g)).toHaveLength(1);
    expect(escapeClosingTag('x = "</SCRIPT>";', 'script')).toBe('x = "<\\/SCRIPT>";');
  });

  it('三个文件都有内容才算完整', () => {
    expect(isComplete({ 'index.html': 'a', 'style.css': 'b' })).toBe(false);
    expect(isComplete({ 'index.html': 'a', 'style.css': 'b', 'main.js': ' ' })).toBe(false);
    expect(isComplete(files)).toBe(true);
  });
});

describe('清理模型的输出', () => {
  it('去掉思考过程和 Markdown 代码围栏', () => {
    expect(cleanModelOutput('<think>嗯，想想</think>\n```css\na{color:red}\n```', 'style.css')).toBe('a{color:red}');
    expect(cleanModelOutput('```\nconst a = 1;\n```', 'main.js')).toBe('const a = 1;');
  });

  it('叮嘱过不要写 body 标签，写了也只取 body 内部', () => {
    expect(cleanModelOutput('<!doctype html><html><body class="x"><main>内容</main></body></html>', 'index.html')).toBe(
      '<main>内容</main>',
    );
  });

  it('正常的文件内容原样保留', () => {
    const css = ':root {\n  --primary: #e2574c;\n}\n';
    expect(cleanModelOutput(css, 'style.css')).toBe(css.trim());
  });

  it('真实模型续写时会在每一段开头带上围栏和文件名：夹在中间的也去掉，结尾的换行留着', () => {
    const raw = 'const a = 1;\n```js\n```main.js\nconst b = 2;\n```\n';
    expect(stripFenceLines(raw)).toBe('const a = 1;\nconst b = 2;\n');
    expect(cleanModelOutput(raw, 'main.js')).toBe('const a = 1;\nconst b = 2;');
    // 围栏紧跟在代码后面、没有另起一行
    expect(cleanModelOutput('const a = 1;\nconst b = 2;```', 'main.js')).toBe('const a = 1;\nconst b = 2;');
  });

  it('内容里正常用到的反引号不受影响', () => {
    const js = 'const s = `多行\n文本`;\nconst t = \'```不是围栏\';\n';
    expect(stripFenceLines(js)).toBe(js);
  });

  it('一段的开头，文件名或一句说明粘在围栏前面：连围栏一起去掉', () => {
    // 真实模型写 main.js 时这样开头：三个反引号开了一个合不上的模板字符串，整个脚本都跑不起来
    expect(appendSegment('', 'main.js```js\nconst a = 1;\n')).toBe('const a = 1;\n');
    expect(cleanModelOutput('main.js```js\nconst a = 1;', 'main.js')).toBe('const a = 1;');
    // 说明在前一行，围栏在后一行
    expect(appendSegment('', '好的，以下是 main.js：\n```js\nconst a = 1;\n')).toBe('const a = 1;\n');
    // 文件名占一行，空一行，再接围栏；或者只有文件名、没有围栏
    expect(appendSegment('', 'main.js\n\n```js\nconst a = 1;\n')).toBe('const a = 1;\n');
    expect(cleanModelOutput('main.js\n\nconst a = 1;', 'main.js')).toBe('const a = 1;');
    // 只回了一个文件名、别的什么都没有：清完是空的，调用方据此从头再要一次
    expect(cleanModelOutput('main.js', 'main.js')).toBe('');
    // 续写的一段也这样开头：前面的内容不动
    expect(appendSegment('const a = 1;\n', 'main.js```js\nconst b = 2;\n')).toBe('const a = 1;\nconst b = 2;\n');
    // 照着提示里的样子回了一行标记
    expect(appendSegment('', '【main.js 开始】\nconst a = 1;\n')).toBe('const a = 1;\n');
  });

  it('代码里的反引号不会被当成开头的围栏', () => {
    const js = 'const fence = \'```js\';\nconst s = `多行\n文本`;\n';
    expect(appendSegment('', js)).toBe(js);
    // 不在段首的，哪怕长得像也不动
    expect(appendSegment('const a = 1;\n', 'const b = 2;\nmain.js```js\n')).toBe('const a = 1;\nconst b = 2;\nmain.js```js\n');
  });
});
