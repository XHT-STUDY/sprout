/**
 * 解析模型输出的 JSON。模型偶尔会在 JSON 外面带点别的东西：
 * 思考过程、Markdown 代码围栏、一句开场白。这里只取最外层的对象。
 */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let body = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(body);
  if (fenced) body = fenced[1].trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) return { ok: false, error: '没有找到 JSON 对象' };
  try {
    return { ok: true, value: JSON.parse(body.slice(start, end + 1)) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
