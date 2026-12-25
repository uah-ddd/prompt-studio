import { chromium } from '@playwright/test';
import { createServer, preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

await mkdir('.checks', { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined), headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
const report = { checks: [], errors };
let production;

async function nodeCount(expected) {
  await page.waitForFunction((count) => document.querySelectorAll('.react-flow__node').length === count, expected);
}

try {
  await page.goto(`${url}/?view=flow`);
  await nodeCount(4);
  await page.getByLabel('工作流名称').fill('浏览器验证项目');
  await page.locator('.variable-field input').fill('测试产品');
  await page.getByRole('button', { name: '预览', exact: true }).first().click();
  assert.ok((await page.locator('.preview-output').textContent()).includes('围绕 测试产品 的目标'));
  report.checks.push('变量替换与预览');

  await page.getByRole('button', { name: '添加参考文档', exact: true }).click();
  await nodeCount(5);
  await page.getByRole('textbox', { name: '资源地址', exact: true }).fill('https://example.com/reference');
  await page.getByLabel('提示词内容').fill('根据以下资料完成任务：{{reference_notes}}');
  await page.getByRole('button', { name: '复制模块', exact: true }).click();
  await nodeCount(6);
  await page.getByRole('button', { name: '删除模块', exact: true }).click();
  await nodeCount(5);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await nodeCount(6);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await nodeCount(5);
  report.checks.push('模块添加、复制、删除、撤销与重做');

  await page.getByRole('button', { name: '适应画布', exact: true }).click();
  await page.waitForTimeout(350);
  const firstNode = page.locator('.react-flow__node[data-id="role"]');
  const before = await firstNode.boundingBox();
  await page.mouse.move(before.x + before.width / 2, before.y + 30);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 55, before.y + 65, { steps: 12 });
  await page.mouse.up();
  const after = await firstNode.boundingBox();
  assert.ok(after.x > before.x + 35);
  report.checks.push('鼠标拖动模块位置');

  const resourceNode = page.locator('.react-flow__node').filter({ hasText: '参考文档' });
  const source = await page.locator('.react-flow__node[data-id="format"] .react-flow__handle-right').boundingBox();
  const target = await resourceNode.locator('.react-flow__handle-left').boundingBox();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 20 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll('.react-flow__edge').length === 4);
  report.checks.push('鼠标连接模块');

  const cycleSource = await resourceNode.locator('.react-flow__handle-right').boundingBox();
  const cycleTarget = await firstNode.locator('.react-flow__handle-left').boundingBox();
  await page.mouse.move(cycleSource.x + cycleSource.width / 2, cycleSource.y + cycleSource.height / 2);
  await page.mouse.down();
  await page.mouse.move(cycleTarget.x + cycleTarget.width / 2, cycleTarget.y + cycleTarget.height / 2, { steps: 15 });
  await page.mouse.up();
  assert.equal(await page.locator('.react-flow__edge').count(), 4);
  report.checks.push('循环连接阻止');

  await page.reload();
  await nodeCount(5);
  assert.equal(await page.getByLabel('工作流名称').inputValue(), '浏览器验证项目');
  assert.equal(await page.locator('.react-flow__edge').count(), 4);
  report.checks.push('浏览器保存恢复');

  await page.getByRole('button', { name: '导出 Prompt', exact: true }).click();
  const markdownDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 Prompt', exact: true }).click();
  const markdown = await markdownDownload;
  await markdown.saveAs(resolve('.checks/prompt.md'));
  const content = await readFile('.checks/prompt.md', 'utf8');
  assert.ok(content.includes('https://example.com/reference'));
  assert.ok(content.includes('测试产品'));
  assert.ok(!content.includes('{{'));
  await page.getByRole('button', { name: 'JSON .json', exact: true }).click();
  const jsonDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 Prompt', exact: true }).click();
  await (await jsonDownload).saveAs(resolve('.checks/prompt.json'));
  assert.equal(JSON.parse(await readFile('.checks/prompt.json', 'utf8')).blocks.length, 5);
  await page.getByRole('button', { name: '复制', exact: true }).click();
  assert.equal(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).blocks.length, 5);
  const workflowDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存工作流', exact: true }).click();
  await (await workflowDownload).saveAs(resolve('.checks/workflow.json'));
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  await page.getByLabel('工作流名称').fill('临时名称');
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(resolve('.checks/workflow.json'));
  await page.waitForFunction(() => document.querySelector('.project-name').value === '浏览器验证项目');
  report.checks.push('Markdown、JSON、剪贴板与工作流往返导入');

  await page.getByLabel('搜索模块').fill('行为约束');
  assert.equal(await page.locator('.template-card').count(), 1);
  await page.getByLabel('搜索模块').fill('');
  await page.getByRole('button', { name: '添加角色设定', exact: true }).click();
  await page.locator('.variable-field input').fill('');
  await page.getByRole('button', { name: '导出 Prompt', exact: true }).click();
  assert.ok((await page.locator('.error-box').textContent()).includes('project_name'));
  assert.equal(await page.getByRole('button', { name: '下载 Prompt', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  await page.locator('.variable-field input').fill('测试产品');
  report.checks.push('模块搜索与缺少变量时阻止导出');

  const card = await page.getByRole('button', { name: '添加行为约束', exact: true }).boundingBox();
  const canvas = await page.locator('.canvas-body').boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2 + 15, card.y + card.height / 2, { steps: 4 });
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2, { steps: 20 });
  await page.mouse.up();
  await nodeCount(7);
  report.checks.push('从模块库拖入画布');

  await page.getByLabel('模块名称', { exact: true }).fill('');
  await page.reload();
  await nodeCount(7);
  await page.locator('.react-flow__node').filter({ hasText: '依据提供的项目资料作答' }).click();
  await page.getByRole('button', { name: '返回流程', exact: true }).click();
  assert.equal(await page.getByLabel('模块名称', { exact: true }).inputValue(), '');
  await page.getByLabel('模块名称', { exact: true }).fill('行为约束');
  report.checks.push('未完成编辑的恢复');

  for (const width of [1920, 1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: window.innerWidth, canvas: document.querySelector('.canvas-body').getBoundingClientRect().width }));
    assert.ok(dimensions.scroll <= width, `窗口宽度 ${width} 出现横向溢出`);
    assert.ok(dimensions.canvas > 200);
  }
  if (await page.getByRole('button', { name: '关闭配置', exact: true }).isVisible()) await page.getByRole('button', { name: '关闭配置', exact: true }).click();
  await page.getByRole('button', { name: '添加模块', exact: true }).click();
  await page.getByRole('button', { name: '添加项目使用指南', exact: true }).click();
  await nodeCount(8);
  await page.getByRole('button', { name: '预览', exact: true }).first().click();
  assert.equal(await page.locator('.inspector').isVisible(), true);
  await page.getByRole('button', { name: '关闭配置', exact: true }).click();
  report.checks.push('五种窗口尺寸与移动端模块操作');

  production = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  await page.goto(`http://127.0.0.1:${production.httpServer.address().port}/?view=flow`);
  await nodeCount(4);
  report.checks.push('生产构建页面加载');
  assert.deepEqual(errors, []);
  await writeFile('.checks/browser-report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  await server.close();
  if (production) await new Promise((resolveClose) => production.httpServer.close(resolveClose));
}
