import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const sample = {
  'package.json': '{"scripts":{"test":"vitest"},"dependencies":{"react":"^19"}}', 'README.md': '# Shop\n\n在线商店示例。\n',
  'src/orders/index.ts': "import { http } from '../shared/http';\nexport function createOrder() {}",
  'src/payment/index.ts': "import { http } from '../shared/http';\nexport class Payment {}",
  'src/shared/http.ts': 'export const http = 1;', 'node_modules/junk/index.js': 'export const junk = 1;',
};
process.env.CLAUDE_CLI_PATH = resolve('tests/fixtures-claude.mjs');
const root = resolve('.checks/sample-shop');
for (const [path, text] of Object.entries(sample)) { await mkdir(dirname(resolve(root, path)), { recursive: true }); await writeFile(resolve(root, path), text); }
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined), headless: true });
const errors = [];
const checks = [];
async function open(setup) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addInitScript(setup);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`);
  return page;
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('prompt-studio-workspace-v1')));

try {
  // 不支持目录选择接口的浏览器使用文件输入。
  let page = await open(() => { delete window.showDirectoryPicker; });
  await button(page, '项目文档').click();
  const choosing = page.waitForEvent('filechooser');
  await button(page, '扫描本地项目').click();
  await (await choosing).setFiles(root);
  await button(page, '添加src/orders').waitFor();
  assert.equal(await page.locator('.template-card').count(), 4);
  assert.equal(await page.getByText('junk').count(), 0);
  checks.push('扫描目录并生成模块文档，忽略依赖目录');

  await button(page, '添加src/orders').dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 200, y: 560 } });
  await button(page, '添加src/payment').dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 520, y: 560 } });
  assert.equal((await state(page)).nodes.length, 6);
  await button(page, '开发新模块').click();
  assert.equal(await button(page, '复制元提示词').isDisabled(), true);
  await page.getByLabel('新模块要完成什么？（必填）', { exact: true }).fill('为订阅业务计算账单');
  await page.getByRole('button', { name: /^采用灵感连接/ }).click();
  const preview = page.getByLabel('元提示词预览', { exact: true });
  const text = await preview.textContent();
  for (const part of ['为订阅业务计算账单', '建立中间模块', '上游 · 提供输入', '下游 · 使用结果', 'createOrder', 'CLAUDE.md']) assert.ok(text.includes(part), part);
  checks.push('拖入文档、采用灵感且保留已填写需求');

  await page.getByRole('button', { name: /^测试先行/ }).click();
  await page.getByLabel('目标工具', { exact: true }).selectOption('codex');
  assert.match(await preview.textContent(), /AGENTS\.md[\s\S]*确认测试因功能缺失而失败/);
  await page.getByLabel('添加相关模块', { exact: true }).selectOption({ label: 'src/shared' });
  await page.getByLabel('src/shared的关系', { exact: true }).selectOption('modify');
  assert.ok((await preview.textContent()).includes('需要修改：src/shared'));
  await button(page, '移出src/shared').click();
  assert.ok(!(await preview.textContent()).includes('需要修改：src/shared'));
  await button(page, '复制元提示词').click();
  await button(page, '已复制').waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), await preview.textContent());
  const downloading = page.waitForEvent('download');
  await button(page, '下载').click();
  await (await downloading).saveAs(resolve('.checks/module.prompt.md'));
  assert.equal(await readFile('.checks/module.prompt.md', 'utf8'), await preview.textContent());
  await page.screenshot({ path: '.checks/develop-desktop.png' });
  checks.push('切换风格与工具、调整关系、复制和下载');

  const before = await preview.textContent();
  await page.reload();
  await button(page, '开发新模块').click();
  assert.equal(await preview.textContent(), before);
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('.modal').scrollWidth <= document.querySelector('.modal').clientWidth), true, `width ${width}`);
  }
  await page.screenshot({ path: '.checks/develop-mobile.png' });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: '.checks/develop-mobile-home.png' });
  await page.context().close();
  checks.push('刷新恢复与不同窗口宽度');

  // 使用浏览器私有文件系统提供真实目录句柄；第一次模拟用户取消。
  page = await open(() => {});
  await page.evaluate(async (files) => {
    const shop = await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true });
    for (const [path, text] of Object.entries(files)) {
      const parts = path.split('/'); let folder = shop;
      for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
      const stream = await (await folder.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await stream.write(text); await stream.close();
    }
    let calls = 0;
    window.showDirectoryPicker = async () => { calls += 1; if (calls === 1) throw new DOMException('cancel', 'AbortError'); if (calls === 2) return shop.getDirectoryHandle('empty', { create: true }); return shop; };
  }, sample);
  await button(page, '开发新模块').click();
  await button(page, '扫描本地项目').click();
  await button(page, '扫描本地项目').click();
  await page.locator('.studio-form').getByRole('alert').filter({ hasText: '没有找到可分析的源代码文件' }).waitFor();
  await button(page, '扫描本地项目').click();
  await page.locator('.studio-project', { hasText: '3 个模块 · 5 个文件' }).waitFor();
  await page.context().close();
  checks.push('目录句柄扫描、取消选择与空目录提示');

  page = await open(() => {});
  await button(page, '开发新模块').click();
  await page.getByLabel('项目路径', { exact: true }).fill(root);
  await button(page, '按路径扫描').click();
  await page.locator('.studio-project', { hasText: '3 个模块 · 5 个文件' }).waitFor();
  const goal = page.getByLabel('新模块要完成什么？（必填）', { exact: true });
  await goal.fill('触发等待');
  await button(page, '用 Claude Code 深入分析').click();
  await button(page, '取消').click();
  await button(page, '用 Claude Code 深入分析').waitFor();
  assert.equal(await page.locator('.studio-form').getByRole('alert').count(), 0);
  await goal.fill('触发失败');
  // 服务端在收到断开后才释放占用，因此失败提示可能需要重试一次。
  await page.waitForTimeout(500);
  await button(page, '用 Claude Code 深入分析').click();
  await page.locator('.studio-form').getByRole('alert').filter({ hasText: '模拟的登录失效' }).waitFor();
  await goal.fill('支持订阅');
  await button(page, '用 Claude Code 深入分析').click();
  await button(page, '采用灵感增加计费模块').click();
  assert.equal(await page.locator('.studio-idea').count(), 1);
  const enriched = await page.getByLabel('元提示词预览', { exact: true }).textContent();
  for (const part of ['支持订阅', '为订单生成账单并支持订阅', '- 输入：订单', '上游 · 提供输入：src/orders', '金额不可为负']) assert.ok(enriched.includes(part), part);
  await page.reload();
  await button(page, '开发新模块').click();
  assert.equal(await page.getByLabel('项目路径', { exact: true }).inputValue(), root);
  await page.locator('.studio-form').getByText('包含 Claude Code 的分析').waitFor();
  await page.context().close();
  checks.push('按路径扫描、Claude Code 分析、取消、失败提示与结果恢复');
  assert.deepEqual(errors, []);
  await writeFile('.checks/develop-report.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
  await server.close();
}
