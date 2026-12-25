import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { initialWorkspace, makeNode } from '../src/model.js';

await mkdir('.checks', { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined), headless: true });
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const workspaceKey = 'prompt-studio-workspace-v1';
const libraryKey = 'prompt-studio-library-v1';
const errors = [];
const checks = [];

// 每个场景使用独立浏览器数据；seed 仅在首次打开时写入。
async function open(seed, setup) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript((data) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
  }, seed);
  if (setup) await context.addInitScript(setup);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`${url}/?view=flow`);
  await page.locator('.topbar').waitFor();
  return page;
}
const stored = (page, key = workspaceKey) => page.evaluate((name) => localStorage.getItem(name), key);

try {
  let page = await open({ [workspaceKey]: '{损坏的工作流', [libraryKey]: '{"version":9}' });
  const banner = page.getByRole('region', { name: '数据恢复提示', exact: true });
  assert.equal(await page.locator('.react-flow__node').count(), 4);
  assert.equal(await banner.getByRole('button', { name: '下载原始数据', exact: true }).count(), 2);
  await page.getByLabel('工作流名称', { exact: true }).fill('恢复后的工作流');
  await page.reload();
  assert.equal(await page.getByLabel('工作流名称', { exact: true }).inputValue(), '恢复后的工作流');
  const row = banner.locator('div', { hasText: '上次的工作流' });
  const downloading = page.waitForEvent('download');
  await row.getByRole('button', { name: '下载原始数据', exact: true }).click();
  await (await downloading).saveAs(resolve('.checks/recovery.txt'));
  assert.equal(await readFile('.checks/recovery.txt', 'utf8'), '{损坏的工作流');
  page.once('dialog', (dialog) => dialog.dismiss());
  await row.getByRole('button', { name: '删除备份', exact: true }).click();
  assert.equal(await row.count(), 1);
  page.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: '删除备份', exact: true }).click();
  await row.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: '.checks/recovery-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: '.checks/recovery-desktop.png' });
  await page.context().close();
  checks.push('损坏数据启动、编辑、刷新、下载原始数据与删除备份');

  page = await open({ [workspaceKey]: '{无法备份' }, () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key, value) {
      if (key.includes('-recovery-')) throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.getByLabel('工作流名称', { exact: true }).fill('不应覆盖');
  assert.ok((await page.locator('.save-status').textContent()).includes('已暂停保存'));
  assert.equal(await stored(page), '{无法备份');
  await page.context().close();
  checks.push('备份写入失败时保留原始数据');

  page = await open({}, () => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } }); });
  await page.getByRole('button', { name: '预览', exact: true }).first().click();
  await page.getByRole('button', { name: '复制 Prompt', exact: true }).click();
  await page.locator('.toast-error', { hasText: '复制失败' }).waitFor();
  await page.locator('.react-flow__node[data-id="role"]').click();
  await page.getByRole('button', { name: '复制当前 Prompt', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '手动复制' }).waitFor();
  await page.context().close();
  checks.push('剪贴板拒绝时显示失败提示');

  const full = initialWorkspace();
  full.edges = [];
  full.nodes = Array.from({ length: 200 }, (_, index) => makeNode('format', { x: (index % 20) * 260, y: Math.floor(index / 20) * 155 }, `n${index}`));
  page = await open({ [workspaceKey]: JSON.stringify(full) });
  await page.getByRole('button', { name: '添加角色设定', exact: true }).click();
  await page.locator('.toast-error', { hasText: '最多包含 200 个模块' }).waitFor();
  assert.equal(JSON.parse(await stored(page)).nodes.length, 200);
  await page.reload();
  assert.equal(await page.getByRole('region', { name: '数据恢复提示', exact: true }).count(), 0);
  assert.equal(JSON.parse(await stored(page)).nodes.length, 200);
  await page.context().close();
  checks.push('达到模块上限时阻止添加且刷新后数据完整');

  const late = makeNode('role', { x: 400, y: 100 }, 'late');
  const early = makeNode('project', { x: 40, y: 100 }, 'early');
  late.data.variables.project_name = '后置默认值';
  early.data.variables.project_name = '前置默认值';
  page = await open({ [workspaceKey]: JSON.stringify({ version: 1, name: '默认值', nodes: [late, early], edges: [{ id: 'e', source: 'early', target: 'late' }], values: {} }) });
  await page.locator('.react-flow__node[data-id="late"]').click();
  assert.equal(await page.getByLabel('词条变量project_name', { exact: true }).inputValue(), '前置默认值');
  assert.ok((await page.locator('.entry-preview').textContent()).includes('前置默认值'));
  await page.getByLabel('词条内容', { exact: true }).fill('使用 {{constructor}}');
  await page.getByLabel('词条变量constructor', { exact: true }).fill('构造方式');
  assert.ok((await page.locator('.entry-preview').textContent()).includes('使用 构造方式'));
  await page.context().close();
  checks.push('变量默认值在输入框与预览一致，内置属性名可作变量');

  assert.deepEqual(errors, []);
  await writeFile('.checks/resilience-report.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
  await server.close();
}
