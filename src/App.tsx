import { useEffect, useRef, useState } from 'react';
import { readSseStream } from '@/lib/sse';

/** 阶段 1 的临时状态页：确认接口和流式链路可用。阶段 2 会替换成正式界面。 */
export default function App() {
  const [health, setHealth] = useState('检查中…');
  const [runtime, setRuntime] = useState('-');
  const [received, setReceived] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState('idle');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then(async (response) => ({ response, data: await response.json() }))
      .then(({ data }) => setHealth(JSON.stringify(data)))
      .catch((err: Error) => setHealth(`接口不可用：${err.message}`));
  }, []);

  async function runStream(seconds: number) {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setReceived(0);
    setElapsed(0);
    setStatus('streaming');
    const started = performance.now();
    try {
      const response = await fetch(`/api/stream-test?seconds=${seconds}`, { signal: abort.signal });
      setRuntime(response.headers.get('x-runtime') ?? '-');
      await readSseStream(response, (event) => {
        if (event.event === 'done') return;
        const payload = JSON.parse(event.data) as { i: number };
        setReceived(payload.i);
        setElapsed(Math.round((performance.now() - started) / 100) / 10);
      });
      setStatus('done');
    } catch (err) {
      setStatus(abort.signal.aborted ? 'aborted' : `error: ${(err as Error).message}`);
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold">Sprout · 部署自检</h1>
      <p className="font-mono text-sm">health: {health}</p>
      <p className="font-mono text-sm">runtime: {runtime}</p>
      <div className="flex gap-3">
        <button className="rounded border px-3 py-1.5" onClick={() => void runStream(60)}>
          开始 60 秒流式测试
        </button>
        <button className="rounded border px-3 py-1.5" onClick={() => void runStream(120)}>
          开始 120 秒流式测试
        </button>
        <button className="rounded border px-3 py-1.5" onClick={() => abortRef.current?.abort()}>
          停止
        </button>
      </div>
      <p className="font-mono text-sm" aria-live="polite">
        status: {status} · received: {received} · elapsed: {elapsed}s
      </p>
    </main>
  );
}
