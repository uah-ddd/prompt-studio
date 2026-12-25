import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createLocalApi, isLocalRequest } from '../server/local-api.js';
import { claudeArguments, findClaude } from '../server/claude-cli.js';
import { analysisSchema, projectDocumentsFor } from '../src/project-scan.js';
import { claudePrompt, skeleton } from '../src/claude-analysis.js';
import { unitsOf } from '../src/module-groups.js';

process.env.CLAUDE_CLI_PATH = resolve('tests/fixtures-claude.mjs');

async function withApi(run) {
  const root = await mkdtemp(join(tmpdir(), 'studio-api-'));
  await mkdir(join(root, 'src/orders'), { recursive: true });
  await writeFile(join(root, 'src/orders/index.ts'), 'export function createOrder() {}');
  const api = createLocalApi();
  const server = createServer((request, response) => api(request, response, () => { response.statusCode = 404; response.end(); }));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}, signal) => fetch(`${origin}/api/local/${path}`, { method: 'POST', signal, headers: { 'content-type': 'application/json', origin, ...headers }, body: JSON.stringify(body) });
  try { await run({ root, origin, post }); }
  finally { server.closeAllConnections(); await new Promise((done) => server.close(done)); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

test('只接受本页面请求，拒绝其他来源、域名与请求类型', () => {
  const headers = { host: '127.0.0.1:5174', origin: 'http://127.0.0.1:5174', 'content-type': 'application/json' };
  assert.equal(isLocalRequest({ method: 'POST', headers }), true);
  assert.equal(isLocalRequest({ method: 'GET', headers: { host: 'localhost:5174' } }), true);
  for (const change of [{ origin: 'https://evil.example' }, { origin: 'http://127.0.0.1:9999' }, { origin: undefined }, { host: 'evil.example:5174', origin: 'http://evil.example:5174' }, { 'content-type': 'text/plain' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal(isLocalRequest({ method: 'POST', headers: { ...headers, ...change } }), false, JSON.stringify(change));
});
test('CLI 不启用任何工具并限制费用', () => {
  const args = claudeArguments({ type: 'object' }, 0.5, 'haiku');
  assert.equal(args[args.indexOf('--tools') + 1], '');
  for (const flag of ['--restricted', '--strict-mcp-config', '--no-session-persistence', '--max-budget-usd']) assert.ok(args.includes(flag));
  assert.ok(!args.join(' ').includes('dangerously'));
  assert.equal(findClaude({ PATH: '' }), null);
});
test('扫描路径并拒绝无效目录与跨站请求', () => withApi(async ({ root, post }) => {
  const { analysis } = await (await post('scan', { path: `"${root}"` })).json();
  assert.equal(analysis.root, root);
  assert.deepEqual(analysis.modules.map((module) => module.path), ['src/orders']);
  for (const path of ['', 'relative', join(root, 'missing'), resolve('/')]) assert.equal((await post('scan', { path })).status, 400, path);
  assert.equal((await post('scan', { path: root }, { origin: 'https://evil.example' })).status, 403);
}));
const ask = (analysis, task, goal = '') => ({ task, goal, project: analysis.name, modules: skeleton(analysis) });
test('按功能归类并忽略不存在的模块，只发送结构信息', () => withApi(async ({ root, post }) => {
  await writeFile(join(root, 'src/orders/index.ts'), "export function createOrder(id: string) {\n  return 'SECRET_BODY';\n}");
  const { analysis } = await (await post('scan', { path: root })).json();
  const request = ask(analysis, 'describe');
  assert.ok(claudePrompt(request).includes('createOrder(id: string)'));
  assert.ok(!claudePrompt(request).includes('SECRET_BODY'));
  const { cost, ...insights } = await (await post('claude', request)).json();
  assert.deepEqual(insights.modules, { 'src/orders': '管理订单的创建' });
  assert.deepEqual(insights.groups, [{ name: '交易流程', description: '管理订单与支付', paths: ['src/orders'] }]);
  assert.deepEqual(unitsOf({ ...analysis, insights: { ...insights, cost } }).map((unit) => unit.path), ['交易流程']);
  const described = { ...analysis, insights: { ...insights, cost } };
  assert.deepEqual(analysisSchema.parse(described), described);
  const documents = projectDocumentsFor(described);
  assert.ok(documents[1].content.includes('src/orders：管理订单的创建'));
  assert.ok(!documents.some((item) => item.content.includes('{{')));
}));
test('按需求推荐模块，需求为空时拒绝', () => withApi(async ({ root, post }) => {
  const { analysis } = await (await post('scan', { path: root })).json();
  const { modules } = await (await post('claude', ask(analysis, 'select', '计费'))).json();
  assert.deepEqual(modules, [{ path: 'src/orders', relation: 'upstream', reason: '提供订单' }]);
  assert.equal((await post('claude', ask(analysis, 'select'))).status, 400);
  assert.equal((await post('claude', { task: 'other' })).status, 400);
}));
test('CLI 失败原因返回页面；取消后可以再次运行', () => withApi(async ({ root, post }) => {
  const { analysis } = await (await post('scan', { path: root })).json();
  assert.match((await (await post('claude', ask(analysis, 'select', '触发失败'))).json()).error, /模拟的登录失效/);
  const controller = new AbortController();
  const waiting = post('claude', ask(analysis, 'select', '触发等待'), {}, controller.signal).catch((error) => error.name);
  await new Promise((done) => setTimeout(done, 300));
  assert.equal((await post('claude', ask(analysis, 'describe'))).status, 409);
  controller.abort();
  assert.equal(await waiting, 'AbortError');
  let status = 409;
  for (let attempt = 0; attempt < 50 && status === 409; attempt += 1) { await new Promise((done) => setTimeout(done, 50)); status = (await post('claude', ask(analysis, 'describe'))).status; }
  assert.equal(status, 200);
}));
