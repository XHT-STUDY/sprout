import { describe, expect, it } from 'vitest';
import { buildDocument, cleanModelOutput, escapeClosingTag, isComplete, PREVIEW_CSP } from '../src/lib/runtime/assemble.ts';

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
});
