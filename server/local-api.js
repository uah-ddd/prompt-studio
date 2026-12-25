import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { analyzeProject } from '../src/project-scan.js';
import { acceptClaudeResult, analysisPrompt, claudeJsonSchema } from '../src/claude-analysis.js';
import { claudeVersion, findClaude, runClaude } from './claude-cli.js';
import { projectRoot, scanDirectory } from './scan-directory.js';

const MAX_BODY = 100_000;
export const BUDGET_USD = 5;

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
        return send(200, { claude: executable ? await claudeVersion(executable) : null, budget: BUDGET_USD });
      }
      if (request.method !== 'POST' || !['/api/local/scan', '/api/local/claude'].includes(path)) return send(404, { error: '接口不存在。' });
      const body = await readBody(request);
      const root = await projectRoot(body.path);
      const { name, files, truncated } = await scanDirectory(root);
      const analysis = { ...analyzeProject(name, files, truncated), root };
      if (path === '/api/local/scan') return send(200, { analysis });

      const executable = findClaude();
      if (!executable) return send(400, { error: '没有找到 Claude Code CLI。请先安装并登录，或用 CLAUDE_CLI_PATH 指定位置。' });
      if (busy) return send(409, { error: '已有一项 Claude Code 分析正在运行。' });
      busy = true;
      const controller = new AbortController();
      response.on('close', () => { if (!response.writableEnded) controller.abort(); });
      response.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
      const write = (value) => { if (!response.destroyed) response.write(`${JSON.stringify(value)}\n`); };
      try {
        const goal = typeof body.goal === 'string' ? body.goal.trim().slice(0, 4000) : '';
        write({ type: 'progress', tool: 'start', target: '' });
        const { output, cost } = await runClaude({ executable, cwd: root, prompt: analysisPrompt(analysis, goal), schema: claudeJsonSchema(), budget: BUDGET_USD, signal: controller.signal, onProgress: ({ tool, target }) => write({ type: 'progress', tool, target: target.startsWith(root) ? target.slice(root.length + 1) : target }) });
        const inside = (file) => { const full = resolve(root, file); return full.startsWith(`${root}${sep}`) && existsSync(full); };
        const { insights, dropped } = acceptClaudeResult(analysis, output, { goal, cost, fileExists: inside });
        write({ type: 'result', analysis: { ...analysis, insights }, dropped });
      } catch (error) { write({ type: 'error', error: error.message }); }
      finally { busy = false; }
      return response.end();
    } catch (error) { return send(400, { error: error.message }); }
  };
}

export function localApiPlugin() {
  return { name: 'prompt-studio-local-api', configureServer(server) { server.middlewares.use(createLocalApi()); }, configurePreviewServer(server) { server.middlewares.use(createLocalApi()); } };
}
