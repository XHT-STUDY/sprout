import type { FileName, QaCheck } from './protocol.ts';

const FILES: FileName[] = ['index.html', 'style.css', 'main.js'];

/**
 * 不需要浏览器就能做的检查。审查员（qa.ts）用它们，冒烟脚本在 Node 里也用它们，
 * 这样「改了提示词之后产出还合不合格」不用打开页面就能知道。
 */
export function staticChecks(files: Record<string, string>): QaCheck[] {
  const syntax = checkSyntax(files);
  // 脚本本身就不合法，页面跑不起来，后面几项不用查了
  if (!syntax.passed) return [syntax];
  return [syntax, checkCss(files['style.css'] ?? ''), checkStyled(files['index.html'] ?? '', files['style.css'] ?? '')];
}

export function checkSyntax(files: Record<string, string>): QaCheck {
  const label = '三个文件齐全、脚本语法正确';
  const script = files['main.js'] ?? '';
  const missing = FILES.filter((name) => !(files[name] ?? '').trim());
  if (missing.length > 0) {
    return { id: 'syntax', label, passed: false, detail: `${missing.join('、')} 没有内容`, files: missing };
  }
  try {
    // 只做语法检查，不会真的执行
    new Function(script);
    return { id: 'syntax', label, passed: true, detail: 'main.js 可以正常解析' };
  } catch (err) {
    return { id: 'syntax', label, passed: false, detail: `main.js：${(err as Error).message}`, file: 'main.js' };
  }
}

/** 样式表的花括号不配对，通常就是文件没写完：从那里往后的规则会整段失效。 */
export function checkCss(css: string): QaCheck {
  const label = '样式表完整';
  if (!css.trim()) {
    return { id: 'css', label, passed: false, detail: 'style.css 没有内容', file: 'style.css' };
  }
  const balance = cssBraceBalance(css);
  if (!balance.balanced) {
    return {
      id: 'css',
      label,
      passed: false,
      detail: `style.css 的花括号不配对（${balance.open} 个左括号、${balance.close} 个右括号），文件可能没写完`,
      file: 'style.css',
    };
  }
  return { id: 'css', label, passed: true, detail: '花括号配对，没有写了一半的注释' };
}

/**
 * 页面上用到的样式类，绝大多数都应该能在样式表里找到规则。
 * 大半找不到，多半是样式表在某个规则的边界处被截断了——这种残缺花括号是配对的，查不出来。
 */
export function checkStyled(html: string, css: string): QaCheck {
  const label = '样式基本齐全';
  const classes = new Set<string>();
  for (const match of html.matchAll(/class\s*=\s*(["'])(.*?)\1/g)) {
    for (const name of match[2].split(/\s+/)) if (name) classes.add(name);
  }
  if (classes.size < 4) {
    return { id: 'styled', label, passed: true, detail: '页面结构很简单，没有多少样式类' };
  }

  const missing = [...classes].filter((name) => !new RegExp(`\\.${escapeRegExp(name)}(?![\\w-])`).test(css));
  if (missing.length >= 3 && missing.length * 2 >= classes.size) {
    return {
      id: 'styled',
      label,
      passed: false,
      detail: `页面用到 ${classes.size} 个样式类，其中 ${missing.length} 个在 style.css 里找不到规则（如 ${missing
        .slice(0, 3)
        .map((name) => `.${name}`)
        .join('、')}），样式表可能不完整`,
      file: 'style.css',
    };
  }
  return {
    id: 'styled',
    label,
    passed: true,
    detail: missing.length === 0 ? `${classes.size} 个样式类都有对应规则` : `${classes.size} 个样式类基本都有对应规则`,
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 数花括号。跳过注释和字符串，顺便发现没写完的注释或字符串。 */
export function cssBraceBalance(css: string): { open: number; close: number; balanced: boolean } {
  let open = 0;
  let close = 0;
  let depth = 0;
  let broken = false;
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      // 注释没有结尾，后面的内容全被当成注释吞掉
      if (end === -1) {
        broken = true;
        break;
      }
      i = end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== ch) {
        if (css[j] === '\\') j += 1;
        j += 1;
      }
      if (j >= css.length) broken = true;
      i = j + 1;
      continue;
    }
    if (ch === '{') {
      open += 1;
      depth += 1;
    } else if (ch === '}') {
      close += 1;
      depth -= 1;
      if (depth < 0) broken = true;
    }
    i += 1;
  }
  return { open, close, balanced: !broken && open === close && depth === 0 };
}
