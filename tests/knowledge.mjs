import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

await mkdir('.checks', { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined), headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const checks = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
const count = (expected) => page.waitForFunction((value) => document.querySelectorAll('.react-flow__node').length === value, expected);
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('prompt-studio-workspace-v1')));

try {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?view=flow`);
  await count(4);
  const dimensions = await page.locator('.prompt-node').evaluateAll((nodes) => nodes.map((node) => ({ width: node.offsetWidth, height: node.offsetHeight })));
  assert.ok(dimensions.every((size) => size.width === 196 && size.height <= 132));
  checks.push('画布模块宽度 196 像素，高度不超过 132 像素');

  await page.getByRole('button', { name: '项目文档', exact: true }).click();
  assert.equal(await page.locator('.template-card').count(), 5);
  await page.getByLabel('预览项目 · 流程与导出', { exact: true }).click();
  assert.ok((await page.locator('.document-preview').textContent()).includes('source 和 target'));
  assert.ok((await page.getByRole('dialog').locator('.document-source').textContent()).includes('src/model.js'));
  await page.getByRole('button', { name: '添加到画布', exact: true }).click();
  await count(5);
  assert.ok((await page.getByLabel('提示词内容').inputValue()).includes('工作流包含'));
  assert.equal((await state()).nodes.at(-1).data.templateKey, 'studio-data');
  checks.push('项目文档预览、来源与添加后完整正文');

  await page.getByLabel('打开模块建议', { exact: true }).click();
  await page.getByLabel('建议任务描述', { exact: true }).fill('完善 Prompt Studio 的手机交互，重构 React 组件，检查导出并运行测试');
  assert.equal(await page.locator('[data-recommendation="studio-data"]').count(), 0);
  assert.equal(await page.locator('[data-recommendation="studio-architecture"]').count(), 1);
  await page.getByLabel('暂不采纳项目 · 代码结构', { exact: true }).click();
  assert.equal(await page.locator('[data-recommendation="studio-architecture"]').count(), 0);
  await page.getByRole('button', { name: '恢复已隐藏的建议', exact: true }).click();
  assert.equal(await page.locator('[data-recommendation="studio-architecture"]').count(), 1);
  checks.push('任务驱动建议、已有文档去重、隐藏和恢复');

  await page.getByLabel('查看建议项目 · 代码结构', { exact: true }).click();
  assert.ok((await page.locator('.document-preview').textContent()).includes('src/recommendations.js'));
  await page.getByRole('button', { name: '采纳并连接', exact: true }).click();
  await count(6);
  let current = await state();
  const architecture = current.nodes.find((node) => node.data.templateKey === 'studio-architecture');
  assert.ok(current.edges.some((edge) => edge.source === architecture.id && edge.target === 'format'));
  assert.equal(await page.locator('[data-recommendation="studio-architecture"]').count(), 0);
  checks.push('建议内容预览、采纳后连接输出格式并移除重复推荐');

  await page.getByLabel('采纳建议 · 验收条件', { exact: true }).click();
  await count(7);
  const accepted = (await state()).nodes.at(-1);
  assert.equal(accepted.data.kind, 'suggestion');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await count(6);
  assert.equal(await page.locator('[data-recommendation="advice-acceptance"]').count(), 1);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await count(7);
  await page.getByRole('button', { name: '模块配置', exact: true }).click();
  await page.getByLabel('提示词内容').fill('验收时检查手机操作、数据恢复与导出顺序。');
  checks.push('建议模块可编辑，采纳支持完整撤销与重做');

  await page.getByRole('button', { name: '导出 Prompt', exact: true }).click();
  let downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 Prompt', exact: true }).click();
  await (await downloading).saveAs(resolve('.checks/knowledge-prompt.md'));
  const markdown = await readFile('.checks/knowledge-prompt.md', 'utf8');
  assert.ok(markdown.includes('参考文件：src/model.js'));
  assert.ok(markdown.includes('验收时检查手机操作'));
  assert.ok(markdown.indexOf('建议 · 验收条件') < markdown.indexOf('. 输出格式'));
  await page.getByRole('button', { name: 'JSON .json', exact: true }).click();
  downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 Prompt', exact: true }).click();
  await (await downloading).saveAs(resolve('.checks/knowledge-prompt.json'));
  const exported = JSON.parse(await readFile('.checks/knowledge-prompt.json', 'utf8'));
  assert.equal(exported.blocks.filter((block) => block.document).length, 2);
  assert.equal(exported.blocks.find((block) => block.kind === 'suggestion').content, '验收时检查手机操作、数据恢复与导出顺序。');
  downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存工作流', exact: true }).click();
  await (await downloading).saveAs(resolve('.checks/knowledge.workflow.json'));
  await page.getByLabel('关闭弹窗', { exact: true }).click();
  await page.reload();
  await count(7);
  await page.getByLabel('打开模块建议', { exact: true }).click();
  assert.ok((await page.getByLabel('建议任务描述').inputValue()).includes('重构 React'));
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(resolve('.checks/knowledge.workflow.json'));
  await count(7);
  current = await state();
  assert.equal(current.nodes.filter((node) => node.data.document).length, 2);
  checks.push('项目来源和建议正文导出，任务描述与工作流往返保存');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('关闭配置', { exact: true }).click();
  await page.getByLabel('打开模块建议', { exact: true }).click();
  await page.getByLabel('采纳项目 · 产品说明', { exact: true }).click();
  await count(8);
  await page.getByLabel('关闭配置', { exact: true }).click();
  await page.getByRole('button', { name: '添加模块', exact: true }).click();
  await page.getByRole('button', { name: '项目文档', exact: true }).click();
  await page.getByLabel('预览项目 · 交互规则', { exact: true }).click();
  await page.getByRole('button', { name: '添加到画布', exact: true }).click();
  await count(9);
  assert.ok((await page.getByLabel('提示词内容').inputValue()).includes('手机'));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  checks.push('手机端建议采纳、文档预览和添加');
  assert.deepEqual(errors, []);
  await writeFile('.checks/knowledge-report.json', JSON.stringify({ checks, dimensions, errors }, null, 2));
  console.log(JSON.stringify({ checks, dimensions, errors }, null, 2));
} finally {
  await browser.close();
  await server.close();
}
