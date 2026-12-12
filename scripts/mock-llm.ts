/**
 * 本地「假模型」：实现 OpenAI 兼容的流式接口，返回固定的三个文件。
 * 用来在不连真实模型、不消耗额度的情况下跑通整条流水线。
 * 运行：node --experimental-strip-types scripts/mock-llm.ts
 */
import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_LLM_PORT || 8790);
const TOKEN = 'sk-test';
const CHARS_PER_CHUNK = 12;
const DELAY_MS = 10;

const CANNED: Record<string, string> = {
  'index.html': `<main class="app">
  <header class="app-header">
    <h1>番茄钟</h1>
    <p class="subtitle">专注 25 分钟，休息 5 分钟</p>
  </header>
  <section class="timer-card">
    <div class="mode-switch">
      <button id="mode-focus" class="mode active" type="button">专注</button>
      <button id="mode-break" class="mode" type="button">休息</button>
    </div>
    <div id="timer" class="timer" role="timer">25:00</div>
    <div class="controls">
      <button id="start" class="btn primary" type="button">开始</button>
      <button id="pause" class="btn" type="button">暂停</button>
      <button id="reset" class="btn ghost" type="button">重置</button>
    </div>
  </section>
  <section class="stats">
    <div class="stat">
      <span id="count" class="stat-value">0</span>
      <span class="stat-label">今天完成</span>
    </div>
    <div class="stat">
      <span id="total" class="stat-value">0 分钟</span>
      <span class="stat-label">专注时长</span>
    </div>
  </section>
</main>
`,
  'style.css': `:root {
  --bg: #f6f7f9;
  --card: #ffffff;
  --ink: #1f2933;
  --muted: #7b8794;
  --line: #e4e7eb;
  --primary: #e2574c;
  --primary-soft: #fdecea;
  --radius: 16px;
  --shadow: 0 10px 30px rgba(31, 41, 51, 0.08);
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--ink);
  background: var(--bg);
}

.app {
  width: min(420px, 100% - 32px);
  padding: 24px 0;
}

.app-header {
  text-align: center;
  margin-bottom: 20px;
}

.app-header h1 {
  margin: 0 0 4px;
  font-size: 28px;
  letter-spacing: -0.02em;
}

.subtitle {
  margin: 0;
  font-size: 14px;
  color: var(--muted);
}

.timer-card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 24px;
  text-align: center;
}

.mode-switch {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: var(--bg);
}

.mode {
  border: 0;
  border-radius: 999px;
  padding: 6px 16px;
  font-size: 13px;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
  transition: background 0.2s, color 0.2s;
}

.mode.active {
  background: var(--card);
  color: var(--ink);
  box-shadow: 0 1px 3px rgba(31, 41, 51, 0.12);
}

.timer {
  margin: 24px 0;
  font-size: 72px;
  font-weight: 200;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.controls {
  display: flex;
  justify-content: center;
  gap: 10px;
}

.btn {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 18px;
  font-size: 14px;
  color: var(--ink);
  background: var(--card);
  cursor: pointer;
  transition: transform 0.15s, background 0.2s, box-shadow 0.2s;
}

.btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(31, 41, 51, 0.1);
}

.btn.primary {
  border-color: var(--primary);
  background: var(--primary);
  color: #fff;
}

.btn.primary:hover {
  background: #cf4b41;
}

.btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--muted);
}

.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 16px;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--primary-soft);
}

.stat-value {
  font-size: 22px;
  font-weight: 600;
}

.stat-label {
  font-size: 12px;
  color: var(--muted);
}

@media (max-width: 600px) {
  .timer {
    font-size: 56px;
  }
}
`,
  'main.js': `(function () {
  var FOCUS = 25 * 60;
  var BREAK = 5 * 60;
  var remaining = FOCUS;
  var mode = 'focus';
  var ticking = false;
  var handle = null;
  var done = 0;

  var el = {
    timer: document.getElementById('timer'),
    start: document.getElementById('start'),
    pause: document.getElementById('pause'),
    reset: document.getElementById('reset'),
    focus: document.getElementById('mode-focus'),
    brk: document.getElementById('mode-break'),
    count: document.getElementById('count'),
    total: document.getElementById('total')
  };

  function render() {
    var minutes = Math.floor(remaining / 60);
    var seconds = remaining % 60;
    el.timer.textContent = minutes + ':' + String(seconds).padStart(2, '0');
    el.focus.classList.toggle('active', mode === 'focus');
    el.brk.classList.toggle('active', mode === 'break');
  }

  function stop() {
    ticking = false;
    clearInterval(handle);
  }

  function tick() {
    remaining -= 1;
    if (remaining <= 0) {
      stop();
      if (mode === 'focus') {
        done += 1;
        el.count.textContent = done;
        el.total.textContent = done * 25 + ' 分钟';
      }
      mode = mode === 'focus' ? 'break' : 'focus';
      remaining = mode === 'focus' ? FOCUS : BREAK;
    }
    render();
  }

  function start() {
    if (ticking) return;
    ticking = true;
    handle = setInterval(tick, 1000);
  }

  el.start.addEventListener('click', start);
  el.pause.addEventListener('click', stop);
  el.reset.addEventListener('click', function () {
    stop();
    remaining = mode === 'focus' ? FOCUS : BREAK;
    render();
  });
  el.focus.addEventListener('click', function () {
    mode = 'focus';
    remaining = FOCUS;
    stop();
    render();
  });
  el.brk.addEventListener('click', function () {
    mode = 'break';
    remaining = BREAK;
    stop();
    render();
  });

  render();
})();
`,
};

const COMMENT: Record<string, string> = {
  'index.html': '<!-- 已按要求修改 -->\n',
  'style.css': '/* 已按要求修改 */\n',
  'main.js': '// 已按要求修改\n',
};

const REPAIR_COMMENT: Record<string, string> = {
  'index.html': '<!-- 已修复审查发现的问题 -->\n',
  'style.css': '/* 已修复审查发现的问题 */\n',
  'main.js': '// 已修复审查发现的问题\n',
};

/** 领队、产品经理、设计师的固定产出 */
const PLANS = {
  create: {
    intent: 'create',
    title: '番茄钟',
    brief: '给想专注的人做一个番茄钟：25 分钟一轮倒计时，可以开始、暂停、重置，并记下今天完成了几个。',
    steps: ['pm', 'design', 'engineer'],
  },
  answer: {
    intent: 'answer',
    title: '番茄钟',
    brief: '用户想了解这个应用是做什么的。',
    steps: [],
    answer: '这是一个番茄钟：一轮专注 25 分钟，然后休息 5 分钟。点「开始」倒计时就开始走，「暂停」可以随时停住，「重置」回到一轮的开头。下面两块数字记着你今天完成了几个番茄、一共专注了多少分钟。',
  },
};

function leadReply(request: string, hasApp: boolean): string {
  if (/[？?]|吗|是什么|介绍一下/.test(request)) return JSON.stringify(PLANS.answer);
  if (!hasApp) return JSON.stringify(PLANS.create);
  const styling = /颜色|配色|样式|圆角|间距|字体/.test(request);
  return JSON.stringify({
    intent: 'modify',
    title: '番茄钟',
    brief: `在现有应用上修改：${request.replace(/\[.*?\]/g, '').trim().slice(0, 60)}`,
    steps: ['engineer'],
    files: styling ? ['style.css'] : ['index.html', 'main.js'],
  });
}

const PRD = {
  name: '番茄钟',
  oneLiner: '一轮 25 分钟，把专注变成可以数得清的小块',
  audience: '想用番茄工作法专注的人',
  features: ['25 分钟专注倒计时，可以开始、暂停、重置', '专注和休息两种模式，一轮结束自动切换', '记录今天完成的番茄数和累计专注时长', '大号数字显示剩余时间，一眼看清'],
  views: ['模式切换', '倒计时', '控制按钮', '今日统计'],
  entities: ['剩余秒数', '当前模式', '已完成个数'],
};

const DESIGN = {
  mood: '温暖、克制，像一张安静的桌面',
  palette: [
    { name: 'primary', hex: '#e2574c', usage: '主按钮、进行中的强调' },
    { name: 'ink', hex: '#1f2933', usage: '标题和数字' },
    { name: 'muted', hex: '#7b8794', usage: '说明文字' },
    { name: 'bg', hex: '#f6f7f9', usage: '页面背景' },
  ],
  fontStack: '系统无衬线字体；倒计时用细字重大号数字，说明文字用常规字重',
  components: ['模式切换', '倒计时数字', '主按钮', '次按钮', '统计卡片'],
};

/** 用户请求里带上这个词，这一轮里每个角色第一次都给出残缺的 JSON，用来演示「不合格就重要」 */
const FLAKY_MARK = '[重试演示]';
const flaked = new Set<string>();

/** 用户请求里带上这个词，写出的 main.js 一加载就报错，用来演示「审查不过 → 修复」 */
const BROKEN_MARK = '[坏脚本]';
const BROKEN_SCRIPT = `// 这一行会让页面一加载就报错
document.getElementById('does-not-exist').addEventListener('click', function () {});
`;

function detectTarget(text: string): string {
  const match = /(?:现在请写|接着写|输出修改后的完整) (index\.html|style\.css|main\.js)/.exec(text);
  return match?.[1] ?? 'main.js';
}

/**
 * 续写请求里带着已写内容的结尾，据此算出该从哪里接着写。
 * 先在「完整文件」里原样找这段结尾；找不到（比如结尾只剩几个空格）再退而求其次，
 * 按最后一个非空行去找。
 */
function resolveContinuation(prompt: string, full: string): string {
  const section = prompt.split('## 接着写')[1] ?? '';
  // 原样取出结尾：贪婪匹配到最后一组围栏，末尾的换行、缩进都保留（围栏后面还可能跟着补充说明）
  const tail = /```\n([\s\S]*)\n```/.exec(section)?.[1] ?? '';
  // 修改时文件开头多了一行注释，所以两种完整版本都试一遍
  for (const candidate of [full, COMMENT[targetOf(prompt)] + full, REPAIR_COMMENT[targetOf(prompt)] + full]) {
    const position = candidate.indexOf(tail);
    if (position !== -1) return candidate.slice(position + tail.length);
  }
  const lastLine = tail.trimEnd().split('\n').at(-1) ?? '';
  const position = full.lastIndexOf(lastLine);
  if (position !== -1) return full.slice(position + lastLine.length);
  return full;
}

function targetOf(prompt: string): string {
  return /(?:现在请写|接着写|输出修改后的完整) (index\.html|style\.css|main\.js)/.exec(prompt)?.[1] ?? 'main.js';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
    res.writeHead(404).end();
    return;
  }
  if (req.headers.authorization !== `Bearer ${TOKEN}`) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Invalid API key', type: 'invalid_request_error', code: 'invalid_api_key' } }));
    return;
  }

  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw) as { messages: { content: string }[]; model?: string };
  const prompt = body.messages.map((message) => message.content).join('\n');
  const system = body.messages[0]?.content ?? '';
  const request = (['## 用户说\n', '## 用户的需求\n', '## 用户需求\n'].map((key) => prompt.split(key)[1]).find(Boolean) ?? '')
    .split('\n')[0];

  const role = system.includes('团队的领队')
    ? 'lead'
    : system.includes('团队的产品经理')
      ? 'pm'
      : system.includes('团队的设计师')
        ? 'design'
        : 'engineer';

  let kind: string;
  let output: string;
  if (role === 'lead' || role === 'pm' || role === 'design') {
    const good =
      role === 'lead' ? leadReply(request, /已有 \d+ 个文件/.test(prompt)) : JSON.stringify(role === 'pm' ? PRD : DESIGN);
    const key = `${role}:${request}`;
    kind = role;
    // 第一次给出残缺的 JSON，前端会带着原因重要一次
    if (request.includes(FLAKY_MARK) && !flaked.has(key) && !prompt.includes('上一次的输出不合格')) {
      flaked.add(key);
      output = `${good.slice(0, Math.floor(good.length * 0.6))}`;
    } else {
      output = good;
    }
  } else {
    const target = detectTarget(prompt);
    const isContinuation = prompt.includes('## 接着写');
    const isRepair = prompt.includes('审查员把应用实际跑了一遍');
    const isEdit = prompt.includes('## 现有代码');
    output = isContinuation ? resolveContinuation(prompt, CANNED[target]) : CANNED[target];
    if (!isContinuation && isRepair) output = REPAIR_COMMENT[target] + output;
    else if (!isContinuation && isEdit) output = COMMENT[target] + output;
    if (request.includes(BROKEN_MARK) && target === 'main.js' && !isContinuation && !isRepair) output = BROKEN_SCRIPT + output;
    kind = `${target}（${isContinuation ? '续写' : isRepair ? '修复' : isEdit ? '修改' : '新写'}）`;
  }

  console.log(`[mock-llm] ${body.model ?? '?'} → ${kind}（${output.length} 字符）`);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  for (let i = 0; i < output.length; i += CHARS_PER_CHUNK) {
    res.write(`data: ${JSON.stringify({ id: 'mock', choices: [{ index: 0, delta: { content: output.slice(i, i + CHARS_PER_CHUNK) } }] })}\n\n`);
    await sleep(DELAY_MS);
  }
  res.write(`data: ${JSON.stringify({ id: 'mock', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { completion_tokens: Math.ceil(output.length / 3.5) } })}\n\n`);
  res.end('data: [DONE]\n\n');
});

server.listen(PORT, () => console.log(`[mock-llm] http://localhost:${PORT}`));
