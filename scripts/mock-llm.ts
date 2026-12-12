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

function detectTarget(text: string): string {
  const match = /(?:现在请写|接着写) (index\.html|style\.css|main\.js)/.exec(text);
  return match?.[1] ?? 'main.js';
}

/** 续写请求里带着已写内容的结尾，据此算出该从哪里接着写。 */
function resolveContinuation(prompt: string, full: string): string {
  const section = prompt.split('## 接着写')[1] ?? '';
  const tail = /```\n([\s\S]*?)\n```/.exec(section)?.[1] ?? '';
  let position = full.indexOf(tail);
  if (position !== -1) return full.slice(position + tail.length).replace(/^\n/, '');
  const lastLine = tail.trimEnd().split('\n').at(-1) ?? '';
  position = full.lastIndexOf(lastLine);
  if (position !== -1) return full.slice(position + lastLine.length).replace(/^\n/, '');
  return full;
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
  const target = detectTarget(prompt);
  const isContinuation = prompt.includes('## 接着写');
  const isEdit = prompt.includes('这是项目里已有的版本');

  let output = isContinuation ? resolveContinuation(prompt, CANNED[target]) : CANNED[target];
  if (!isContinuation && isEdit) output = COMMENT[target] + output;

  console.log(`[mock-llm] ${body.model ?? '?'} → ${target}（${isContinuation ? '续写' : isEdit ? '修改' : '新写'}，${output.length} 字符）`);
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
