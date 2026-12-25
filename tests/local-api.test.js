import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createLocalApi, isLocalRequest } from '../server/local-api.js';
import { claudeArguments, findClaude } from '../server/claude-cli.js';
import { analysisSchema, projectDocumentsFor } from '../src/project-scan.js';
import { getInspirations } from '../src/inspirations.js';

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
const events = async (response) => (await response.text()).trim().split('\n').map((line) => JSON.parse(line));

test('只接受本页面请求，拒绝其他来源、域名与请求类型', () => {
  const headers = { host: '127.0.0.1:5174', origin: 'http://127.0.0.1:5174', 'content-type': 'application/json' };
  assert.equal(isLocalRequest({ method: 'POST', headers }), true);
  assert.equal(isLocalRequest({ method: 'GET', headers: { host: 'localhost:5174' } }), true);
  for (const change of [{ origin: 'https://evil.example' }, { origin: 'http://127.0.0.1:9999' }, { origin: undefined }, { host: 'evil.example:5174', origin: 'http://evil.example:5174' }, { 'content-type': 'text/plain' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal(isLocalRequest({ method: 'POST', headers: { ...headers, ...change } }), false, JSON.stringify(change));
});
test('CLI 仅启用只读工具并限制费用', () => {
  const args = claudeArguments({ type: 'object' }, 5);
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Glob,Grep');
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
test('Claude 分析合并到文档与灵感，丢弃不存在的模块和依据', () => withApi(async ({ root, post }) => {
  const list = await events(await post('claude', { path: root, goal: '支持订阅' }));
  assert.ok(list.some((event) => event.type === 'progress' && event.target === 'src/orders/index.ts'));
  const { analysis, dropped } = list.at(-1);
  assert.equal(dropped, 2);
  assert.deepEqual(analysisSchema.parse(analysis), analysis);
  const documents = projectDocumentsFor(analysis);
  assert.ok(documents[1].content.includes('金额不可为负'));
  assert.ok(!documents.some((item) => item.content.includes('{{') || item.content.includes('虚构模块')));
  const [idea, ...rest] = getInspirations(analysis);
  assert.equal(rest.length, 0);
  assert.match(idea.patch.goal, /订阅/);
  assert.deepEqual(Object.keys(idea.relations), ['project:overview', 'project:module:src/orders']);
}));
test('CLI 失败原因返回页面；取消后可以再次运行', () => withApi(async ({ root, post }) => {
  assert.match((await events(await post('claude', { path: root, goal: '触发失败' }))).at(-1).error, /模拟的登录失效/);
  const controller = new AbortController();
  const waiting = await post('claude', { path: root, goal: '触发等待' }, {}, controller.signal);
  assert.equal((await post('claude', { path: root })).status, 409);
  controller.abort();
  await waiting.text().catch(() => {});
  let status = 409;
  for (let attempt = 0; attempt < 50 && status === 409; attempt += 1) { await new Promise((done) => setTimeout(done, 50)); const response = await post('claude', { path: root }); status = response.status; await response.text(); }
  assert.equal(status, 200);
}));
