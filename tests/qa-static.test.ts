import { describe, expect, it } from 'vitest';
import sample from '../src/lib/sample.json';
import { checkCss, checkStyled, checkSyntax, cssBraceBalance, staticChecks } from '../src/lib/qa-static.ts';

const sampleFiles = sample.files as Record<string, string>;

describe('样式表的花括号', () => {
  it('正常的样式表是配对的，注释和字符串里的括号不算', () => {
    expect(cssBraceBalance('a { color: red; }\n@media (max-width: 600px) { a { color: blue; } }').balanced).toBe(true);
    expect(cssBraceBalance('/* { */ a { content: "}"; }').balanced).toBe(true);
    expect(cssBraceBalance(sampleFiles['style.css']).balanced).toBe(true);
  });

  it('写了一半的样式表能看出来', () => {
    expect(cssBraceBalance('a { color: red; }\n\nbody {\n  margin: 0;').balanced).toBe(false);
    expect(cssBraceBalance('a { color: red; }\n/* 没写完').balanced).toBe(false);
    expect(cssBraceBalance('a { content: "abc; } b { }').balanced).toBe(false);
    expect(cssBraceBalance('a { } } b { } c { }').balanced).toBe(false);
  });
});

describe('审查员的静态检查', () => {
  it('内置示例三项全过', () => {
    const checks = staticChecks(sampleFiles);
    expect(checks.map((check) => check.id)).toEqual(['syntax', 'css', 'styled']);
    expect(checks.every((check) => check.passed)).toBe(true);
  });

  it('样式表在某个规则的边界处被截断：括号是配对的，靠「样式类找不到规则」抓出来', () => {
    const css = sampleFiles['style.css'];
    let end = -1;
    for (let rule = 0; rule < 4; rule += 1) end = css.indexOf('}\n', end + 1) + 1;
    const truncated = css.slice(0, end);

    expect(cssBraceBalance(truncated).balanced).toBe(true);
    expect(checkCss(truncated).passed).toBe(true);

    const styled = checkStyled(sampleFiles['index.html'], truncated);
    expect(styled.passed).toBe(false);
    expect(styled.file).toBe('style.css');
    expect(styled.detail).toContain('样式表可能不完整');
  });

  it('少数只给脚本用的类名没有规则，不算问题', () => {
    const html = '<div class="card js-hook"><span class="title"></span><button class="btn"></button></div>';
    expect(checkStyled(html, '.card{}.title{}.btn{}').passed).toBe(true);
  });

  it('脚本语法错误时指出 main.js，并且不再往下查', () => {
    const checks = staticChecks({ ...sampleFiles, 'main.js': 'const a = ;' });
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ id: 'syntax', passed: false, file: 'main.js' });
    expect(checks[0].detail).toContain('main.js：');
  });

  it('缺了文件时指出缺的是哪个', () => {
    const check = checkSyntax({ 'index.html': '<main></main>', 'style.css': 'a{}' });
    expect(check.passed).toBe(false);
    expect(check.files).toEqual(['main.js']);
  });
});
