// 本地服务仅在 npm run dev 或 npm run preview 时存在；静态部署时返回 null。
export async function serviceStatus() {
  try {
    const response = await fetch('/api/local/status');
    return response.ok && response.headers.get('content-type')?.includes('json') ? await response.json() : null;
  } catch { return null; }
}

const post = (path, body, signal) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });

async function read(response) {
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
export const scanPath = async (path) => (await read(await post('/api/local/scan', { path }))).analysis;
export const askClaude = async (request, signal) => read(await post('/api/local/claude', request, signal));
