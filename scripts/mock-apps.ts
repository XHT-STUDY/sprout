/**
 * 假模型会做的几个应用：每个都是写好的三个文件，加上领队、产品经理、设计师的固定产出。
 *
 * 假模型不会真的「生成」。它按需求里的关键词挑一个现成的应用原样返回；
 * 都对不上，就给一个介绍页，标题取自需求。这样不花额度也能看出「不同的想法得到不同的应用」。
 * scripts/mock-llm.ts 把这些内容通过 OpenAI 兼容的流式接口发出去。
 */
import type { ChatMessage } from '../server/llm.ts';
import { CONTINUATION_MARK } from '../server/prompts.ts';
import type { Design, FileName, Prd } from '../src/lib/protocol.ts';

export interface MockApp {
  /** 这些标记出现在请求里（现有代码、需求卡），就说明项目用的是这个应用 */
  signatures: string[];
  /** 用户需求里对得上这些词就选它 */
  keywords: RegExp;
  title: string;
  brief: string;
  prd: Prd;
  design: Design;
  answer: string;
  files: (title: string) => Record<FileName, string>;
}

/** 不同应用共用的一套版式，只换主色 */
function baseCss(primary: string, soft: string, bg: string): string {
  return `:root {
  --bg: ${bg};
  --card: #ffffff;
  --ink: #1f2933;
  --muted: #7b8794;
  --line: #e4e7eb;
  --primary: ${primary};
  --primary-soft: ${soft};
  --radius: 16px;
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
  width: min(440px, 100% - 32px);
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

.card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: 0 10px 30px rgba(31, 41, 51, 0.08);
  padding: 20px;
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
  filter: brightness(0.92);
}

.btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--muted);
}
`;
}

const pomodoro: MockApp = {
  signatures: ['id="mode-focus"', 'data-app="pomodoro"'],
  keywords: /番茄|专注计时/,
  title: '番茄钟',
  brief: '给想专注的人做一个番茄钟：25 分钟一轮倒计时，可以开始、暂停、重置，并记下今天完成了几个。',
  prd: {
    name: '番茄钟',
    oneLiner: '一轮 25 分钟，把专注变成可以数得清的小块',
    audience: '想用番茄工作法专注的人',
    features: ['25 分钟专注倒计时，可以开始、暂停、重置', '专注和休息两种模式，一轮结束自动切换', '记录今天完成的番茄数和累计专注时长', '大号数字显示剩余时间，一眼看清'],
    views: ['模式切换', '倒计时', '控制按钮', '今日统计'],
    entities: ['剩余秒数', '当前模式', '已完成个数'],
  },
  design: {
    mood: '温暖、克制，像一张安静的桌面',
    palette: [
      { name: 'primary', hex: '#e2574c', usage: '主按钮、进行中的强调' },
      { name: 'ink', hex: '#1f2933', usage: '标题和数字' },
      { name: 'muted', hex: '#7b8794', usage: '说明文字' },
      { name: 'bg', hex: '#f6f7f9', usage: '页面背景' },
    ],
    fontStack: '系统无衬线字体；倒计时用细字重大号数字，说明文字用常规字重',
    components: ['模式切换', '倒计时数字', '主按钮', '次按钮', '统计卡片'],
  },
  answer:
    '这是一个番茄钟：一轮专注 25 分钟，然后休息 5 分钟。点「开始」倒计时就开始走，「暂停」可以随时停住，「重置」回到一轮的开头。下面两块数字记着你今天完成了几个番茄、一共专注了多少分钟。',
  files: () => ({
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
  }),
};

const todo: MockApp = {
  signatures: ['id="todo-form"'],
  keywords: /待办|任务清单|清单/,
  title: '待办清单',
  brief: '做一个待办清单：能添加、勾选完成、删除任务，按「全部 / 未完成 / 已完成」筛选，底部显示还剩几件没做。',
  prd: {
    name: '待办清单',
    oneLiner: '把今天要做的事写下来，做完一件勾一件',
    audience: '想把手头的事情理清楚的人',
    features: ['添加新任务，回车或点「添加」都行', '点圆圈勾选完成，再点一次取消', '每条任务可以单独删除', '按全部、未完成、已完成筛选', '一键清除所有已完成的任务'],
    views: ['输入区', '任务列表', '筛选与统计'],
    entities: ['任务', '完成状态', '当前筛选'],
  },
  design: {
    mood: '清爽、轻快，像一张刚换新的便签',
    palette: [
      { name: 'primary', hex: '#2f9e77', usage: '主按钮、完成态的强调' },
      { name: 'ink', hex: '#1f2933', usage: '标题和任务文字' },
      { name: 'muted', hex: '#7b8794', usage: '说明文字' },
      { name: 'bg', hex: '#f4f8f6', usage: '页面背景' },
    ],
    fontStack: '系统无衬线字体；任务文字用常规字重，数量用等宽数字',
    components: ['输入框', '主按钮', '任务行', '筛选按钮', '幽灵按钮'],
  },
  answer:
    '这是一个待办清单：在输入框里写一件事，回车或点「添加」就会加到列表最上面。点任务前面的圆圈可以勾选完成，右边的「删除」把它移走。底部能按「全部 / 未完成 / 已完成」筛选，也会告诉你还剩几件没做。',
  files: () => ({
    'index.html': `<main class="app">
  <header class="app-header">
    <h1>待办清单</h1>
    <p class="subtitle">把今天要做的事写下来，做完一件勾一件</p>
  </header>
  <section class="card">
    <form id="todo-form" class="add">
      <input id="todo-input" class="field" type="text" placeholder="添加一件事…" autocomplete="off" aria-label="新任务" />
      <button id="todo-add" class="btn primary" type="submit">添加</button>
    </form>
    <ul id="todo-list" class="list" aria-label="任务列表"></ul>
    <footer class="bar">
      <span id="todo-left" class="left">还剩 0 件没做</span>
      <div class="filters" role="group" aria-label="筛选">
        <button class="filter active" data-filter="all" type="button">全部</button>
        <button class="filter" data-filter="active" type="button">未完成</button>
        <button class="filter" data-filter="done" type="button">已完成</button>
      </div>
      <button id="todo-clear" class="btn ghost" type="button">清除已完成</button>
    </footer>
  </section>
</main>
`,
    'style.css': `${baseCss('#2f9e77', '#e6f4ee', '#f4f8f6')}
.add {
  display: flex;
  gap: 8px;
}

.field {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 15px;
  color: var(--ink);
  background: var(--card);
}

.field:focus {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
  border-color: transparent;
}

.list {
  list-style: none;
  margin: 16px 0;
  padding: 0;
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 4px;
  border-bottom: 1px solid var(--line);
}

.check {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 2px solid var(--line);
  border-radius: 50%;
  background: var(--card);
  color: var(--primary);
  font-size: 14px;
  line-height: 18px;
  cursor: pointer;
}

.item.done .check {
  border-color: var(--primary);
  background: var(--primary-soft);
}

.text {
  flex: 1;
  font-size: 15px;
  word-break: break-word;
}

.item.done .text {
  color: var(--muted);
  text-decoration: line-through;
}

.del {
  flex: none;
  border: 0;
  padding: 4px 6px;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  cursor: pointer;
}

.del:hover {
  background: var(--primary-soft);
  color: var(--ink);
}

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.left {
  font-size: 13px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.filters {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--bg);
}

.filter {
  border: 0;
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 13px;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}

.filter.active {
  background: var(--card);
  color: var(--ink);
  box-shadow: 0 1px 3px rgba(31, 41, 51, 0.12);
}
`,
    'main.js': `(function () {
  var tasks = [
    { text: '整理这周的笔记', done: false },
    { text: '回一封邮件', done: true },
    { text: '出去走二十分钟', done: false }
  ];
  var filter = 'all';

  var el = {
    form: document.getElementById('todo-form'),
    input: document.getElementById('todo-input'),
    list: document.getElementById('todo-list'),
    left: document.getElementById('todo-left'),
    clear: document.getElementById('todo-clear')
  };

  // 当前筛选下应该显示的任务
  function visible() {
    return tasks.filter(function (task) {
      return filter === 'all' || (filter === 'done') === task.done;
    });
  }

  function render() {
    el.list.textContent = '';
    visible().forEach(function (task) {
      var item = document.createElement('li');
      item.className = 'item' + (task.done ? ' done' : '');

      var check = document.createElement('button');
      check.type = 'button';
      check.className = 'check';
      check.textContent = task.done ? '✓' : '';
      check.title = task.done ? '标记为未完成' : '标记为已完成';
      check.addEventListener('click', function () {
        task.done = !task.done;
        render();
      });

      var text = document.createElement('span');
      text.className = 'text';
      text.textContent = task.text;

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '删除';
      del.addEventListener('click', function () {
        tasks.splice(tasks.indexOf(task), 1);
        render();
      });

      item.append(check, text, del);
      el.list.append(item);
    });
    var left = tasks.filter(function (task) { return !task.done; }).length;
    el.left.textContent = '还剩 ' + left + ' 件没做';
  }

  el.form.addEventListener('submit', function (event) {
    event.preventDefault();
    var text = el.input.value.trim();
    if (!text) return;
    tasks.unshift({ text: text, done: false });
    el.input.value = '';
    render();
  });

  el.clear.addEventListener('click', function () {
    tasks = tasks.filter(function (task) { return !task.done; });
    render();
  });

  var filters = document.querySelectorAll('.filter');
  filters.forEach(function (button) {
    button.addEventListener('click', function () {
      filter = button.getAttribute('data-filter');
      filters.forEach(function (other) {
        other.classList.toggle('active', other === button);
      });
      render();
    });
  });

  render();
})();
`,
  }),
};

const snake: MockApp = {
  signatures: ['id="snake-board"'],
  keywords: /贪吃蛇|吃蛇/,
  title: '贪吃蛇',
  brief: '做一个贪吃蛇游戏：方向键控制，吃到食物加 10 分、身体变长，撞墙或撞到自己就结束，并记录本次的最高分。',
  prd: {
    name: '贪吃蛇',
    oneLiner: '一条蛇、一个棋盘，越吃越长',
    audience: '想随手玩一局小游戏的人',
    features: ['方向键控制转向，不能直接掉头', '吃到食物加 10 分，身体长一节', '撞墙或撞到自己，这一局结束', '显示当前得分和本次会话的最高分', '可以暂停，再接着走'],
    views: ['计分区', '棋盘', '控制按钮'],
    entities: ['蛇身', '食物', '得分'],
  },
  design: {
    mood: '干净、专注，像一块画了格子的黑板',
    palette: [
      { name: 'primary', hex: '#2b6cb0', usage: '主按钮、蛇头' },
      { name: 'ink', hex: '#1f2933', usage: '标题和得分' },
      { name: 'muted', hex: '#7b8794', usage: '说明文字' },
      { name: 'bg', hex: '#f1f5fb', usage: '页面背景' },
    ],
    fontStack: '系统无衬线字体；得分用等宽粗体数字',
    components: ['棋盘画布', '主按钮', '次按钮', '状态文字'],
  },
  answer:
    '这是一个贪吃蛇游戏：用键盘上的方向键控制蛇的走向，吃到红色的食物就加 10 分，身体也会长一节。撞到墙或者撞到自己，这一局就结束了，点「开始」再来。右上角的「最高」记着这次玩到的最高分。',
  files: () => ({
    'index.html': `<main class="app">
  <header class="app-header">
    <h1>贪吃蛇</h1>
    <p class="subtitle">用方向键控制，吃到食物加分，撞墙就结束</p>
  </header>
  <section class="card">
    <div class="scorebar">
      <span class="score">得分 <strong id="snake-score">0</strong></span>
      <span class="score">最高 <strong id="snake-best">0</strong></span>
      <span id="snake-state" class="state">还没开始</span>
    </div>
    <canvas id="snake-board" width="360" height="360" aria-label="贪吃蛇棋盘"></canvas>
    <div class="controls">
      <button id="snake-start" class="btn primary" type="button">开始</button>
      <button id="snake-pause" class="btn" type="button">暂停</button>
    </div>
  </section>
</main>
`,
    'style.css': `${baseCss('#2b6cb0', '#dbeafe', '#f1f5fb')}
.scorebar {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;
}

.score {
  font-size: 14px;
  color: var(--muted);
}

.score strong {
  margin-left: 2px;
  font-size: 18px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.state {
  margin-left: auto;
  font-size: 13px;
  color: var(--muted);
}

canvas {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
}

.controls {
  display: flex;
  gap: 10px;
  margin-top: 16px;
}
`,
    'main.js': `(function () {
  var SIZE = 18;
  var CELL = 20;
  var snake = [];
  var direction = 'right';
  var nextDirection = 'right';
  var food = { x: 5, y: 5 };
  var score = 0;
  var best = 0;
  var running = false;
  var over = false;
  var handle = null;

  var canvas = document.getElementById('snake-board');
  var ctx = canvas.getContext('2d');
  var el = {
    score: document.getElementById('snake-score'),
    best: document.getElementById('snake-best'),
    state: document.getElementById('snake-state'),
    start: document.getElementById('snake-start'),
    pause: document.getElementById('snake-pause')
  };

  function reset() {
    snake = [{ x: 9, y: 9 }, { x: 8, y: 9 }, { x: 7, y: 9 }];
    direction = 'right';
    nextDirection = 'right';
    score = 0;
    over = false;
    placeFood();
  }

  function placeFood() {
    var spot = food;
    // 食物不能落在蛇身上
    var taken = true;
    while (taken) {
      spot = { x: Math.floor(Math.random() * SIZE), y: Math.floor(Math.random() * SIZE) };
      taken = snake.some(function (part) { return part.x === spot.x && part.y === spot.y; });
    }
    food = spot;
  }

  function draw() {
    ctx.fillStyle = '#f1f5fb';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#e2574c';
    ctx.fillRect(food.x * CELL + 4, food.y * CELL + 4, CELL - 8, CELL - 8);
    snake.forEach(function (part, index) {
      ctx.fillStyle = index === 0 ? '#1f2933' : '#2b6cb0';
      ctx.fillRect(part.x * CELL + 1, part.y * CELL + 1, CELL - 2, CELL - 2);
    });
    el.score.textContent = score;
    el.best.textContent = best;
  }

  function halt(message) {
    running = false;
    clearInterval(handle);
    el.state.textContent = message;
  }

  function run() {
    if (running) return;
    running = true;
    el.state.textContent = '进行中';
    handle = setInterval(step, 130);
  }

  function step() {
    direction = nextDirection;
    var head = { x: snake[0].x, y: snake[0].y };
    if (direction === 'right') head.x += 1;
    if (direction === 'left') head.x -= 1;
    if (direction === 'up') head.y -= 1;
    if (direction === 'down') head.y += 1;
    var hitWall = head.x < 0 || head.y < 0 || head.x >= SIZE || head.y >= SIZE;
    var hitSelf = snake.some(function (part) { return part.x === head.x && part.y === head.y; });
    if (hitWall || hitSelf) {
      over = true;
      halt('撞到了，点「开始」再来一局');
      return;
    }
    snake.unshift(head);
    if (head.x === food.x && head.y === food.y) {
      score += 10;
      best = Math.max(best, score);
      placeFood();
    } else {
      snake.pop();
    }
    draw();
  }

  el.start.addEventListener('click', function () {
    if (over) reset();
    run();
  });

  el.pause.addEventListener('click', function () {
    if (running) halt('已暂停，点「开始」接着走');
  });

  var keys = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  var opposite = { up: 'down', down: 'up', left: 'right', right: 'left' };
  document.addEventListener('keydown', function (event) {
    var wanted = keys[event.key];
    if (!wanted) return;
    event.preventDefault();
    // 不能直接掉头
    if (wanted !== opposite[direction]) nextDirection = wanted;
    if (over) reset();
    run();
  });

  reset();
  draw();
})();
`,
  }),
};

const TAGLINES = ['打开就能用，不用等', '少点几下，事情就办完了', '把复杂留给我们，把简单留给你', '今天就开始，五分钟上手'];

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] as string);
}

/** 兜底的介绍页：哪个现成的应用都对不上时用它，标题取自需求 */
const landing: MockApp = {
  signatures: ['data-app="landing"'],
  keywords: /$^/,
  // 没有固定的名字：标题每次从需求里取
  title: '',
  brief: '为一个想法做一个介绍页：主标题、一句标语、三个卖点，和一个醒目的按钮。',
  prd: {
    name: '介绍页',
    oneLiner: '一眼说清这是什么、为什么值得试',
    audience: '第一次听说这个想法的人',
    features: ['主标题和一句标语', '三个卖点卡片', '醒目的行动按钮', '可以换一句标语看看'],
    views: ['首屏', '卖点'],
    entities: ['标语', '卖点'],
  },
  design: {
    mood: '明亮、有信心，像一张海报',
    palette: [
      { name: 'primary', hex: '#6b46c1', usage: '主按钮、标题上的强调' },
      { name: 'ink', hex: '#1f2933', usage: '标题和正文' },
      { name: 'muted', hex: '#7b8794', usage: '说明文字' },
      { name: 'bg', hex: '#f7f5fc', usage: '页面背景' },
    ],
    fontStack: '系统无衬线字体；主标题用大号粗体，正文用常规字重',
    components: ['首屏', '行动按钮', '卖点卡片'],
  },
  answer: '这是一个介绍页：最上面是主标题和一句标语，下面三张卡片写着卖点。点「换一句标语」可以轮换标语，看看哪一句更顺口。',
  files: (title) => ({
    'index.html': `<main class="page" data-app="landing">
  <header class="hero">
    <p class="eyebrow">新产品</p>
    <h1>${escapeHtml(title)}</h1>
    <p id="landing-tagline" class="tagline">${TAGLINES[0]}</p>
    <div class="actions">
      <button id="landing-cta" class="btn primary" type="button">立即开始</button>
      <button id="landing-more" class="btn" type="button">换一句标语</button>
    </div>
    <p id="landing-note" class="note" hidden>谢谢关注！这个按钮只是演示。</p>
  </header>
  <section class="features">
    <article class="feature">
      <h2>打开就能用</h2>
      <p>不用安装，也不用注册。</p>
    </article>
    <article class="feature">
      <h2>手机上也清楚</h2>
      <p>窄屏下自动排成一列。</p>
    </article>
    <article class="feature">
      <h2>改起来快</h2>
      <p>接着说一句话就能调整。</p>
    </article>
  </section>
</main>
`,
    'style.css': `${baseCss('#6b46c1', '#efe9fb', '#f7f5fc')}
.page {
  width: min(760px, 100% - 32px);
  margin: 0 auto;
  padding: 56px 0 40px;
}

.hero {
  text-align: center;
}

.eyebrow {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--primary);
}

.hero h1 {
  margin: 0 0 12px;
  font-size: 40px;
  line-height: 1.15;
  letter-spacing: -0.02em;
}

.tagline {
  margin: 0 auto 24px;
  max-width: 30em;
  font-size: 18px;
  color: var(--muted);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.note {
  margin: 12px 0 0;
  font-size: 14px;
  color: var(--primary);
}

.features {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin-top: 40px;
}

.feature {
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
}

.feature h2 {
  margin: 0 0 6px;
  font-size: 17px;
}

.feature p {
  margin: 0;
  font-size: 14px;
  color: var(--muted);
}

@media (max-width: 600px) {
  .hero h1 {
    font-size: 30px;
  }

  .features {
    grid-template-columns: 1fr;
  }
}
`,
    'main.js': `(function () {
  var taglines = ${JSON.stringify(TAGLINES)};
  var index = 0;

  var tagline = document.getElementById('landing-tagline');
  var more = document.getElementById('landing-more');
  var cta = document.getElementById('landing-cta');
  var note = document.getElementById('landing-note');

  more.addEventListener('click', function () {
    index = (index + 1) % taglines.length;
    tagline.textContent = taglines[index];
  });

  cta.addEventListener('click', function () {
    note.hidden = false;
  });
})();
`,
  }),
};

const FIXED: MockApp[] = [pomodoro, todo, snake];

/** 需求里对不上现成的应用时，从需求里取一个标题：「做一个记账仪表盘：…」得到「记账仪表盘」 */
export function titleFromRequest(request: string): string {
  const clean = request.replace(/\[.*?\]/g, ' ').replace(/\s+/g, ' ').trim();
  const after = clean.includes('做一个') ? clean.slice(clean.indexOf('做一个') + 3) : clean;
  return after.split(/[：:，,。；;！!？?]/)[0].trim().slice(0, 18) || '新应用';
}

export interface Picked {
  app: MockApp;
  title: string;
}

/**
 * 同一次运行里，每次请求都带着同一句用户需求。认出是哪个应用之后，按这句话记下来，
 * 后面的续写请求只带着半截文件，也能对上号。
 */
const pickedByRequest = new Map<string, Picked>();

function remember(picked: Picked, request: string): Picked {
  pickedByRequest.set(request, picked);
  return picked;
}

/**
 * 这个请求说的是哪个应用。
 * 请求里带着现有代码、需求卡或项目名时，先按它们认（最可靠）；认不出再按用户需求查记过的，最后才按关键词挑。
 */
export function appFor(prompt: string, request: string): Picked {
  for (const app of FIXED) {
    if (app.signatures.some((mark) => prompt.includes(mark)) || prompt.includes(`"name":"${app.prd.name}"`)) {
      return remember({ app, title: app.title }, request);
    }
  }
  const seen = pickedByRequest.get(request);
  // 还没有代码、但项目已经有名字（比如刚点过「新建项目」）：按名字认
  const projectName = /- 名称：(.+)/.exec(prompt)?.[1];
  const byName = FIXED.find((item) => item.title === projectName);
  if (byName) return remember({ app: byName, title: byName.title }, request);
  if (prompt.includes('data-app="landing"')) {
    const title = /- 名称：(.+)/.exec(prompt)?.[1] ?? /<h1>([^<]+)<\/h1>/.exec(prompt)?.[1] ?? seen?.title ?? '新应用';
    return remember({ app: landing, title }, request);
  }
  // 需求卡里写着名字、又不是上面几个：只能是介绍页
  const named = /"name":"([^"]+)"/.exec(prompt)?.[1];
  if (named) return remember({ app: landing, title: named }, request);
  if (seen) return seen;
  const app = FIXED.find((item) => item.keywords.test(request)) ?? landing;
  return remember({ app, title: app.title || titleFromRequest(request) }, request);
}

export const COMMENT: Record<string, string> = {
  'index.html': '<!-- 已按要求修改 -->\n',
  'style.css': '/* 已按要求修改 */\n',
  'main.js': '// 已按要求修改\n',
};

export const REPAIR_COMMENT: Record<string, string> = {
  'index.html': '<!-- 已修复审查发现的问题 -->\n',
  'style.css': '/* 已修复审查发现的问题 */\n',
  'main.js': '// 已修复审查发现的问题\n',
};

export function targetOf(prompt: string): string {
  return /(?:现在请写|接着写|输出修改后的完整) (index\.html|style\.css|main\.js)/.exec(prompt)?.[1] ?? 'main.js';
}

/** 同一个文件可能带过两行注释，三种版本都算数 */
function variants(app: MockApp, title: string, target: string): string[] {
  const full = app.files(title)[target as FileName];
  return [full, COMMENT[target] + full, REPAIR_COMMENT[target] + full];
}

/** 续写请求以已写内容的最后一截结尾，前面紧挨着一行标记：原样取出来，末尾的换行、缩进都保留 */
function tailOf(prompt: string): string {
  const section = prompt.split('## 接着写')[1] ?? '';
  const at = section.indexOf(CONTINUATION_MARK);
  return at === -1 ? '' : section.slice(at + CONTINUATION_MARK.length + 1);
}

/**
 * 续写请求里带着已写内容的结尾，据此算出该从哪里接着写。
 * 先在「完整文件」里原样找这段结尾；找不到（比如结尾只剩几个空格）再退而求其次，按最后一个非空行去找。
 */
export function resolveContinuation(prompt: string, app: MockApp, title: string): string {
  const target = targetOf(prompt) as FileName;
  const tail = tailOf(prompt);
  for (const candidate of variants(app, title, target)) {
    const position = candidate.indexOf(tail);
    if (position !== -1) return candidate.slice(position + tail.length);
  }
  const full = app.files(title)[target];
  const lastLine = tail.trimEnd().split('\n').at(-1) ?? '';
  const position = full.lastIndexOf(lastLine);
  if (position !== -1) return full.slice(position + lastLine.length);
  return full;
}

/** 假模型会做的全部应用（介绍页带一个示例标题），测试用：检查每个都过得了审查 */
export function allPicked(): Picked[] {
  return [...FIXED.map((app) => ({ app, title: app.title })), { app: landing, title: '记账仪表盘' }];
}

/** 领队、产品经理、设计师的固定产出 */
function roleOutput(role: 'lead' | 'pm' | 'design', picked: Picked, request: string, hasApp: boolean): string {
  const { app } = picked;
  if (role !== 'lead') return JSON.stringify(role === 'pm' ? { ...app.prd, name: picked.title } : app.design);
  if (/[？?]|吗|是什么|介绍一下/.test(request)) {
    return JSON.stringify({ intent: 'answer', title: picked.title, brief: `用户想了解${picked.title}是做什么的。`, steps: [], answer: app.answer });
  }
  if (!hasApp) return JSON.stringify({ intent: 'create', title: picked.title, brief: app.brief, steps: ['pm', 'design', 'engineer'] });
  const styling = /颜色|配色|样式|圆角|间距|字体/.test(request);
  return JSON.stringify({
    intent: 'modify',
    title: picked.title,
    brief: `在现有应用上修改：${request.replace(/\[.*?\]/g, '').trim().slice(0, 60)}`,
    steps: ['engineer'],
    files: styling ? ['style.css'] : ['index.html', 'main.js'],
  });
}

/** 用户请求里带上这个词，这一轮里每个角色第一次都给出残缺的 JSON，用来演示「不合格就再要一次」 */
const FLAKY_MARK = '[重试演示]';
const flaked = new Set<string>();

/** 用户请求里带上这个词，写出的 main.js 一加载就报错，用来演示「审查不过 → 修复」 */
const BROKEN_MARK = '[坏脚本]';
const BROKEN_SCRIPT = `// 这一行会让页面一加载就报错
document.getElementById('does-not-exist').addEventListener('click', function () {});
`;

/** 测试之间把记下的东西清掉 */
export function resetMockState(): void {
  flaked.clear();
  pickedByRequest.clear();
}

/**
 * 假模型对一个请求的回答：流式接口最后发出去的就是这段文字。
 *
 * @returns output 回答的全文；kind 用来看日志
 */
export function mockReply(messages: ChatMessage[]): { output: string; kind: string } {
  const system = messages[0]?.role === 'system' ? messages[0].content : '';
  // 只看用户这一侧的内容：系统提示里带着格式示例（比如 "name":"产品名"），不能拿来判断是哪个应用
  const prompt = messages.filter((message) => message.role !== 'system').map((message) => message.content).join('\n');
  const request = (['## 用户说\n', '## 用户的需求\n', '## 用户需求\n'].map((key) => prompt.split(key)[1]).find(Boolean) ?? '')
    .split('\n')[0];
  const role = system.includes('团队的领队')
    ? 'lead'
    : system.includes('团队的产品经理')
      ? 'pm'
      : system.includes('团队的设计师')
        ? 'design'
        : 'engineer';

  if (role !== 'engineer') {
    const good = roleOutput(role, appFor(prompt, request), request, /已有 \d+ 个文件/.test(prompt));
    const key = `${role}:${request}`;
    // 第一次给出残缺的 JSON，前端会带着原因再要一次
    if (request.includes(FLAKY_MARK) && !flaked.has(key) && !prompt.includes('上一次的输出不合格')) {
      flaked.add(key);
      return { output: good.slice(0, Math.floor(good.length * 0.6)), kind: `${role}（故意给一份残缺的）` };
    }
    return { output: good, kind: role };
  }

  const target = targetOf(prompt);
  const isContinuation = prompt.includes('## 接着写');
  const isRepair = prompt.includes('审查员把应用实际跑了一遍');
  const isEdit = prompt.includes('## 现有代码');
  const { app, title } = appFor(prompt, request);
  let output = isContinuation ? resolveContinuation(prompt, app, title) : app.files(title)[target as FileName];
  if (!isContinuation && isRepair) output = REPAIR_COMMENT[target] + output;
  else if (!isContinuation && isEdit) output = COMMENT[target] + output;
  if (request.includes(BROKEN_MARK) && target === 'main.js' && !isContinuation && !isRepair) output = BROKEN_SCRIPT + output;
  return { output, kind: `${target}（${isContinuation ? '续写' : isRepair ? '修复' : isEdit ? '修改' : '新写'}）` };
}
