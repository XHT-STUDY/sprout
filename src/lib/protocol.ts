// 这里的 schema 前端、服务端、云函数都在用。校验库按名字引入：整包引入的话，
// 光它就有四十多万字节，按名字引入只带走用到的那几个，首屏和云函数都小得多。
import { array, discriminatedUnion, enum as enumerate, literal, number, object, record, string } from 'zod';
import type * as z from 'zod';

/** 生成的应用固定由这三个文件组成。 */
export const FILE_NAMES = ['index.html', 'style.css', 'main.js'] as const;
export type FileName = (typeof FILE_NAMES)[number];

export const FILE_META: Record<FileName, { label: string; language: string }> = {
  'index.html': { label: 'index.html', language: 'html' },
  'style.css': { label: 'style.css', language: 'css' },
  'main.js': { label: 'main.js', language: 'javascript' },
};

export const MAX_REQUEST_LENGTH = 2000;
export const MAX_FILE_CHARS = 60000;

export const prdSchema = object({
  name: string().max(60),
  oneLiner: string().max(200),
  audience: string().max(200),
  features: array(string().max(80)).max(6),
  views: array(string().max(80)).max(6),
  entities: array(string().max(60)).max(6),
});
export type Prd = z.infer<typeof prdSchema>;

// 长度上限都比提示词里要求的宽一些：提示词负责让模型第一次就写对，这里只拦住离谱的
export const designSchema = object({
  mood: string().max(80),
  palette: array(object({ name: string().max(30), hex: string().regex(/^#[0-9a-fA-F]{6}$/), usage: string().max(80) })).min(3).max(6),
  fontStack: string().max(160),
  components: array(string().max(60)).max(8),
});
export type Design = z.infer<typeof designSchema>;

export const leadPlanSchema = object({
  intent: enumerate(['create', 'modify', 'answer']),
  title: string().max(40),
  brief: string().max(200),
  steps: array(enumerate(['pm', 'design', 'engineer'])).max(3),
  /** 追加修改时，需要改动的文件 */
  files: array(enumerate(FILE_NAMES)).max(3).optional(),
  answer: string().max(1500).optional(),
});
export type LeadPlan = z.infer<typeof leadPlanSchema>;

/** 会发给模型的阶段。qa 由前端本地执行，不经过模型。 */
export const STAGES = ['lead', 'pm', 'design', 'engineer'] as const;
export type Stage = (typeof STAGES)[number];

/** POST /api/run 的请求体。前端和服务端共用这一份校验。 */
export const runRequestSchema = object({
  stage: enumerate(STAGES),
  request: string().trim().min(1).max(MAX_REQUEST_LENGTH),
  project: object({
    title: string().max(120).optional(),
    prd: prdSchema.optional(),
    design: designSchema.optional(),
    /** 本次运行里已经写好的文件 */
    files: record(string().max(60), string().max(MAX_FILE_CHARS)),
    /** 项目里已有的旧版本（追加修改时才有） */
    previous: record(string().max(60), string().max(MAX_FILE_CHARS)).optional(),
    /** 工程师阶段必填：这次要写的文件 */
    target: enumerate(FILE_NAMES).optional(),
    /** 续写时传入：这个文件已经写好的内容 */
    prefix: string().max(MAX_FILE_CHARS).optional(),
    errors: array(string().max(500)).max(10).optional(),
    /** 补充说明：领队的简报、上次出错的原因等 */
    note: string().max(600).optional(),
  }),
}).refine((body) => body.stage !== 'engineer' || Boolean(body.project.target), {
  message: '工程师阶段必须指定要写的文件',
  path: ['project', 'target'],
});
export type RunRequest = z.infer<typeof runRequestSchema>;

export type RunFinish = 'stop' | 'budget' | 'length';

/** /api/run 的 SSE 事件 */
export type RunEvent =
  | { type: 'start'; model: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; finish: RunFinish; outputTokens: number; model: string; firstTokenMs: number }
  | { type: 'error'; code: string; message: string };

/** 错误码。前端据此决定是重试、换一种提示，还是不提供重试。 */
export const ERROR_MESSAGES: Record<string, string> = {
  quota_exhausted: '模型的免费额度已经用完，暂时无法继续生成',
  rate_limited: '当前使用的人有点多，稍等几秒再试',
  timeout: '模型响应超时了，请重试',
  model_error: '模型服务暂时不可用，请稍后重试',
  not_configured: '站点还没有配置模型密钥',
  bad_request: '这条请求不太合适，换个说法试试',
  bad_output: '模型这次给出的内容不完整，请重试',
  empty_output: '模型没有返回内容，请重试',
  stream_ended: '连接中断了，请重试',
  network_error: '网络连接中断了，请重试',
  http_error: '请求失败，请重试',
};

export function messageForError(code: string, fallback?: string): string {
  return ERROR_MESSAGES[code] ?? fallback ?? ERROR_MESSAGES.http_error;
}

// ---- 预览运行时桥的消息 ----

export const bridgeMessageSchema = discriminatedUnion('type', [
  object({ type: literal('ready') }),
  object({
    type: literal('console'),
    level: enumerate(['log', 'info', 'warn', 'error']),
    args: array(string()),
  }),
  object({
    type: literal('error'),
    message: string(),
    source: string(),
    line: number(),
    col: number(),
  }),
  object({ type: literal('stats'), interactive: number(), textLength: number().optional() }),
  object({ type: literal('pick'), selector: string(), snippet: string(), text: string() }),
]);
export type BridgeMessage = z.infer<typeof bridgeMessageSchema>;

export type ParentMessage = { type: 'pickMode'; on: boolean };

// ---- 客户端的数据模型 ----

export type StepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

export interface QaCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  /** 这一项没过时，问题多半出在这个文件上。修复时据此决定让工程师改哪几个文件 */
  file?: FileName;
  /** 涉及多个文件时都列在这里 */
  files?: FileName[];
}

export interface QaReport {
  passed: boolean;
  checks: QaCheck[];
  interactive: number;
}

/** 各个阶段做完后留下的产物，跟着步骤一起保存 */
export interface StepArtifacts {
  lead?: LeadPlan;
  prd?: Prd;
  design?: Design;
  qa?: QaReport;
}

export interface StepState {
  stage: Stage | 'qa';
  label: string;
  status: StepStatus;
  target?: FileName;
  /** 流式生成中的草稿，停止后用来续跑 */
  draft?: string;
  /** 这一步额外交代给模型的话：领队的简报、审查发现的问题 */
  note?: string;
  /** 是审查后追加的修复步骤 */
  repair?: boolean;
  artifact?: StepArtifacts;
  startedAt?: number;
  endedAt?: number;
  error?: string;
}

export type RunStatus = 'running' | 'stopped' | 'done' | 'error';

export interface RunRecord {
  id: string;
  userMessage: string;
  status: RunStatus;
  steps: StepState[];
  error?: { code: string; message: string };
  startedAt: number;
  endedAt?: number;
  /** 这次运行之前几次尝试（停止、出错）已经花掉的时间，毫秒 */
  ranMs: number;
  outputTokens: number;
  /** 这次运行开始前的文件。追加修改时作为「现有版本」交给工程师。 */
  baseFiles?: Record<string, string>;
  /** 这次运行存下来的版本；只是回答问题的运行没有 */
  versionId?: string;
}

export interface Version {
  id: string;
  n: number;
  label: string;
  files: Record<string, string>;
  createdAt: number;
}

export interface Project {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  prd?: Prd;
  design?: Design;
  files: Record<string, string>;
  versions: Version[];
  runs: RunRecord[];
  schemaVersion: 1;
}

export const EXAMPLE_PROMPTS: { title: string; prompt: string; hint: string }[] = [
  {
    title: '番茄钟',
    hint: '25 分钟一轮的专注计时',
    prompt: '做一个番茄钟：25 分钟专注计时，可以开始、暂停、重置，并显示今天完成了几个番茄。',
  },
  {
    title: '待办清单',
    hint: '添加、勾选、筛选、删除',
    prompt: '做一个待办清单：能添加、勾选完成、删除任务，可以按「全部 / 未完成 / 已完成」筛选，底部显示剩余数量。',
  },
  {
    title: '记忆翻牌',
    hint: '4×4 翻牌配对小游戏',
    prompt: '做一个 4×4 的记忆翻牌游戏：翻开两张一样的牌就会消除，记录步数和用时，全部配对后显示成绩。',
  },
  {
    title: '记账仪表盘',
    hint: '示例数据的收支占比',
    prompt: '做一个记账仪表盘：用示例数据展示本月的收入和支出，按分类显示占比，可以切换月份看趋势。',
  },
  {
    title: '产品落地页',
    hint: '带校验的订阅表单',
    prompt: '为一个虚构的 AI 笔记应用做一个落地页，包含主标题、卖点、功能卡片和一个带校验的订阅表单。',
  },
  {
    title: '贪吃蛇',
    hint: '方向键控制，记录最高分',
    prompt: '做一个贪吃蛇游戏：用方向键控制，吃到食物加分、撞墙结束，并记录历史最高分。',
  },
];

export const SMOKE_PROMPTS: string[] = EXAMPLE_PROMPTS.slice(0, 5).map((item) => item.prompt);
