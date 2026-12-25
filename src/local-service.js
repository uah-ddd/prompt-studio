// 本地服务仅在 npm run dev 或 npm run preview 时存在；静态部署时返回 null。
export async function serviceStatus() {
  try {
    const response = await fetch('/api/local/status');
    return response.ok && response.headers.get('content-type')?.includes('json') ? await response.json() : null;
  } catch { return null; }
}

const post = (path, body, signal) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });

export async function scanPath(path) {
  const response = await post('/api/local/scan', { path });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.analysis;
}

export async function analyzeWithClaude({ path, goal, signal, onProgress }) {
  const response = await post('/api/local/claude', { path, goal }, signal);
  if (!response.ok) throw new Error((await response.json()).error);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error('连接已中断，分析没有完成。');
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const event = JSON.parse(line);
      if (event.type === 'progress') onProgress(event);
      else if (event.type === 'error') throw new Error(event.error);
      else return event;
    }
  }
}
