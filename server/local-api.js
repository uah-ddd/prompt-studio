import { tmpdir } from 'node:os';
import { analyzeProject } from '../src/project-scan.js';
import { acceptClaudeResult, claudeJsonSchema, claudePrompt, requestSchema } from '../src/claude-analysis.js';
import { claudeVersion, findClaude, runClaude } from './claude-cli.js';
import { projectRoot, scanDirectory } from './scan-directory.js';

const MAX_BODY = 400_000;

// 本接口可以读取本机目录，只接受本页面发出的请求：Host 防止 DNS 重绑定，Origin 防止其他网页调用。
export function isLocalRequest({ method, headers }) {
  const host = headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return false;
  if (headers.origin ? headers.origin !== `http://${host}` : method !== 'GET') return false;
  if (headers['sec-fetch-site'] && !['same-origin', 'none'].includes(headers['sec-fetch-site'])) return false;
  return method === 'GET' || /^application\/json\b/.test(headers['content-type'] ?? '');
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) { body += chunk; if (body.length > MAX_BODY) throw new Error('请求内容过长。'); }
  return JSON.parse(body);
}

export function createLocalApi() {
  let busy = false;
  return async (request, response, next) => {
    const path = request.url.split('?')[0];
    if (!path.startsWith('/api/local/')) return next();
    const send = (status, value) => { response.statusCode = status; response.setHeader('content-type', 'application/json; charset=utf-8'); response.end(JSON.stringify(value)); };
    if (!isLocalRequest(request)) return send(403, { error: '仅接受本页面的请求。' });
    try {
      if (request.method === 'GET' && path === '/api/local/status') {
        const executable = findClaude();
        return send(200, { claude: executable ? await claudeVersion(executable) : null });
      }
      if (request.method !== 'POST' || !['/api/local/scan', '/api/local/claude'].includes(path)) return send(404, { error: '接口不存在。' });
      const body = await readBody(request);
      if (path === '/api/local/scan') {
        const root = await projectRoot(body.path);
        const { name, files, truncated } = await scanDirectory(root);
        return send(200, { analysis: { ...analyzeProject(name, files, truncated), root } });
      }
      const parsed = requestSchema.safeParse(body);
      if (!parsed.success) return send(400, { error: parsed.error.issues[0].message });
      const executable = findClaude();
      if (!executable) return send(400, { error: '没有找到 Claude Code CLI。请先安装并登录，或用 CLAUDE_CLI_PATH 指定位置。' });
      if (busy) return send(409, { error: '上一项请求仍在进行。' });
      busy = true;
      const controller = new AbortController();
      response.on('close', () => { if (!response.writableEnded) controller.abort(); });
      try {
        const { output, cost } = await runClaude({ executable, cwd: tmpdir(), prompt: claudePrompt(parsed.data), schema: claudeJsonSchema(parsed.data.task), signal: controller.signal });
        return send(200, { ...acceptClaudeResult(parsed.data, output), cost });
      } finally { busy = false; }
    } catch (error) { return send(400, { error: error.message }); }
  };
}

export function localApiPlugin() {
  return { name: 'prompt-studio-local-api', configureServer(server) { server.middlewares.use(createLocalApi()); }, configurePreviewServer(server) { server.middlewares.use(createLocalApi()); } };
}
