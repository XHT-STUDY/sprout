/**
 * 本地「假模型」：实现 OpenAI 兼容的流式接口，返回几个写好的应用。
 * 回答什么在 scripts/mock-apps.ts 里（那边有测试），这里只负责接口和流式输出。
 * 用来在不连真实模型、不消耗额度的情况下跑通整条流水线。
 * 运行：node --experimental-strip-types scripts/mock-llm.ts
 */
import { createServer } from 'node:http';
import type { ChatMessage } from '../server/llm.ts';
import { mockReply } from './mock-apps.ts';

const PORT = Number(process.env.MOCK_LLM_PORT || 8790);
const TOKEN = 'sk-test';
const CHARS_PER_CHUNK = 12;
const DELAY_MS = 10;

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
  const body = JSON.parse(raw) as { messages: ChatMessage[]; model?: string };
  const { output, kind } = mockReply(body.messages);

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
