import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

await mkdir('.checks', { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined), headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
const checks = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('prompt-studio-workspace-v1')));
const focus = () => page.getByRole('region', { name: '单块编辑', exact: true });

try {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?view=flow`);
  await page.locator('.react-flow__node[data-id="role"]').click();
  await focus().waitFor();
  assert.equal(await page.locator('.library').isVisible(), false);
  assert.equal(await page.locator('.inspector').isVisible(), false);
  assert.equal(await page.getByLabel('当前模块词条', { exact: true }).isVisible(), true);
  assert.equal(await page.getByLabel('当前模块建议', { exact: true }).isVisible(), true);
  const original = await page.getByLabel('词条内容', { exact: true }).inputValue();
  assert.ok(original.includes('经验丰富的产品设计师'));
  checks.push('点击模块后左右面板切换到当前 Prompt');

  await page.getByRole('button', { name: '添加空白词条', exact: true }).click();
  await page.getByLabel('词条名称', { exact: true }).fill('执行要求');
  await page.getByLabel('词条内容', { exact: true }).fill('仅处理当前模块，保留 {{review_rule}}。');
  await page.getByLabel('词条变量review_rule', { exact: true }).fill('检查依据');
  assert.ok((await page.locator('.entry-preview').textContent()).includes('保留 检查依据'));
  await page.getByLabel('启用词条执行要求', { exact: true }).uncheck();
  assert.ok(!(await page.locator('.entry-preview').textContent()).includes('仅处理当前模块'));
  assert.equal(await page.getByLabel('词条变量review_rule', { exact: true }).count(), 0);
  await page.getByLabel('启用词条执行要求', { exact: true }).check();
  assert.equal(await page.getByLabel('词条变量review_rule', { exact: true }).inputValue(), '检查依据');
  checks.push('词条添加、编辑、变量替换和启用开关');

  await page.getByLabel('词条上移', { exact: true }).click();
  let current = await state();
  assert.equal(current.nodes[0].data.entries[0].title, '执行要求');
  await page.getByLabel('删除当前词条', { exact: true }).click();
  assert.equal(await page.getByLabel('启用词条执行要求', { exact: true }).count(), 0);
  await focus().getByRole('button', { name: '撤销', exact: true }).click();
  assert.equal(await page.getByLabel('启用词条执行要求', { exact: true }).count(), 1);
  await page.getByLabel('采纳词条建议验收方法', { exact: true }).click();
  assert.equal((await state()).nodes.length, 4);
  assert.equal(await page.getByLabel('采纳词条建议验收方法', { exact: true }).count(), 0);
  assert.equal(await page.getByLabel('词条名称', { exact: true }).inputValue(), '验收方法');
  checks.push('词条排序、删除、撤销及建议加入当前模块');

  await page.getByRole('button', { name: '复制当前 Prompt', exact: true }).click();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(clipboard.includes('检查步骤'));
  assert.ok(!clipboard.includes('## 2. 项目背景'));
  await page.getByLabel('切换当前模块', { exact: true }).selectOption('task');
  assert.equal(await page.getByLabel('启用词条执行要求', { exact: true }).count(), 0);
  await page.getByLabel('切换当前模块', { exact: true }).selectOption('role');
  assert.equal(await page.getByLabel('启用词条执行要求', { exact: true }).count(), 1);
  await page.getByLabel('启用词条执行要求', { exact: true }).uncheck();
  checks.push('单块复制与模块切换保持内容独立');

  await page.getByRole('button', { name: '返回流程', exact: true }).click();
  assert.equal(await page.locator('.library').isVisible(), true);
  assert.equal(await page.locator('.react-flow__edge').count(), 3);
  await page.getByRole('button', { name: '导出 Prompt', exact: true }).click();
  let downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 Prompt', exact: true }).click();
  await (await downloading).saveAs(resolve('.checks/entries-prompt.md'));
  const output = await readFile('.checks/entries-prompt.md', 'utf8');
  assert.ok(output.includes('检查步骤'));
  assert.ok(!output.includes('仅处理当前模块'));
  downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存工作流', exact: true }).click();
  await (await downloading).saveAs(resolve('.checks/entries.workflow.json'));
  await page.getByLabel('关闭弹窗', { exact: true }).click();
  await page.reload();
  await page.locator('.react-flow__node[data-id="role"]').click();
  assert.equal(await page.getByLabel('启用词条执行要求', { exact: true }).isChecked(), false);
  await page.getByLabel('编辑词条执行要求', { exact: true }).click();
  assert.equal(await page.getByLabel('词条内容', { exact: true }).inputValue(), '仅处理当前模块，保留 {{review_rule}}。');
  await page.getByRole('button', { name: '返回流程', exact: true }).click();
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(resolve('.checks/entries.workflow.json'));
  await page.locator('.react-flow__node[data-id="role"]').click();
  assert.equal(await page.getByLabel('启用词条执行要求', { exact: true }).isChecked(), false);
  checks.push('导出只包含启用词条，刷新与导入保留停用内容');

  for (const width of [1920, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  }
  await page.getByRole('button', { name: '内容词条', exact: true }).click();
  await page.getByLabel('启用词条执行要求', { exact: true }).check();
  await page.getByLabel('编辑词条执行要求', { exact: true }).click();
  await page.getByLabel('词条内容', { exact: true }).fill('手机端编辑的要求');
  await page.getByRole('button', { name: '建议与预览', exact: true }).click();
  assert.ok((await page.locator('.entry-preview').textContent()).includes('手机端编辑的要求'));
  await page.getByRole('button', { name: '返回流程', exact: true }).click();
  checks.push('不同窗口尺寸与手机词条选择、编辑和预览');
  assert.deepEqual(errors, []);
  await writeFile('.checks/entries-report.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
  await server.close();
}
