import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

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
  await page.getByLabel('关闭模块库', { exact: true }).click();
  assert.equal(await page.locator('.library').isVisible(), false);
  await page.getByLabel('打开模块库', { exact: true }).click();
  assert.equal(await page.locator('.library').isVisible(), true);
  checks.push('模块库关闭与打开');

  await page.getByRole('button', { name: '创建自定义模块', exact: true }).click();
  await page.getByRole('button', { name: '创建模块', exact: true }).click();
  assert.ok((await page.getByRole('alert').textContent()).includes('名称'));
  await page.getByLabel('自定义模块名称', { exact: true }).fill('项目审阅指南');
  await page.getByLabel('模块类型').selectOption('knowledge');
  await page.getByRole('button', { name: '创建模块', exact: true }).click();
  await count(5);
  await page.getByLabel('提示词内容').fill('请遵循项目审阅规则。');
  await page.getByRole('button', { name: '插入变量', exact: true }).click();
  await page.getByLabel('变量名称', { exact: true }).fill('review_scope');
  await page.getByLabel('变量值', { exact: true }).fill('交互设计');
  await page.getByRole('button', { name: '插入正文', exact: true }).click();
  assert.ok((await page.getByLabel('提示词内容').inputValue()).includes('{{review_scope}}'));
  await page.getByRole('button', { name: '保存到模块库', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: '添加项目审阅指南', exact: true }).click();
  await count(6);
  assert.equal(await page.locator('.variable-field input').inputValue(), '交互设计');
  checks.push('自定义模块创建、变量插入、保存与刷新后复用');

  await page.getByLabel('模块说明', { exact: true }).fill('记录完整的一次编辑');
  await page.getByLabel('模块说明', { exact: true }).pressSequentially('内容');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  assert.equal(await page.getByLabel('模块说明', { exact: true }).inputValue(), '自定义提示词模块');
  await page.getByRole('button', { name: '重做', exact: true }).click();
  assert.equal(await page.getByLabel('模块说明', { exact: true }).inputValue(), '记录完整的一次编辑内容');
  checks.push('连续文字编辑按字段撤销与重做');

  const selectedId = (await state()).nodes.find((node) => node.selected).id;
  await page.getByLabel('连接到模块', { exact: true }).selectOption('role');
  await page.getByRole('button', { name: '连接', exact: true }).click();
  assert.equal((await state()).edges.length, 4);
  await page.getByRole('button', { name: '角色设定', exact: true }).click();
  assert.equal(await page.getByLabel('连接到模块').locator(`option[value="${selectedId}"]`).count(), 0);
  const addedEdge = (await state()).edges.find((edge) => edge.source === selectedId);
  await page.getByLabel(`删除连接${addedEdge.id}`, { exact: true }).click();
  assert.equal((await state()).edges.length, 3);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  assert.equal((await state()).edges.length, 4);
  checks.push('连接面板新增、循环选项过滤、删除与恢复');

  await page.getByLabel('适应画布', { exact: true }).click();
  await page.waitForTimeout(350);
  await page.locator('.react-flow__node[data-id="role"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: /复制模块/ }).click();
  await count(7);
  await page.locator('.canvas-toolbar').click({ position: { x: 3, y: 3 } });
  await page.keyboard.press('Control+z');
  await count(6);
  await page.keyboard.press('Control+Shift+z');
  await count(7);
  await page.keyboard.press('Control+a');
  await page.getByLabel('删除选中内容', { exact: true }).click();
  await count(0);
  await page.keyboard.press('Control+z');
  await count(7);
  checks.push('右键菜单、快捷键与批量选择删除恢复');

  const beforeArrangement = (await state()).nodes.map((node) => node.position);
  await page.getByLabel('画布设置', { exact: true }).click();
  await page.getByRole('switch', { name: '显示小地图' }).click();
  assert.equal(await page.locator('.react-flow__minimap').count(), 0);
  await page.getByLabel('画布操作模式', { exact: true }).selectOption('select');
  await page.getByRole('button', { name: '排列模块', exact: true }).click();
  assert.notDeepEqual((await state()).nodes.map((node) => node.position), beforeArrangement);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  assert.deepEqual((await state()).nodes.map((node) => node.position), beforeArrangement);
  checks.push('画布设置、小地图切换与自动排列撤销');

  await page.getByLabel('模块名称', { exact: true }).fill('');
  await page.getByRole('button', { name: /项待完善/ }).click();
  await page.getByRole('button', { name: /请填写模块名称/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-field="title"]') === document.activeElement);
  await page.getByLabel('模块名称', { exact: true }).fill('已完成的模块');
  checks.push('检查提示定位到模块输入框');

  await page.getByLabel('工作流操作', { exact: true }).click();
  await page.getByRole('button', { name: /新建空白工作流/ }).click();
  await count(0);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await count(7);
  checks.push('新建空白工作流与恢复');

  await page.setViewportSize({ width: 390, height: 844 });
  if (await page.getByLabel('关闭配置', { exact: true }).isVisible()) await page.getByLabel('关闭配置', { exact: true }).click();
  await page.getByRole('button', { name: '添加模块', exact: true }).click();
  await page.getByRole('button', { name: '创建自定义模块', exact: true }).click();
  await page.getByLabel('自定义模块名称', { exact: true }).fill('移动端模块');
  await page.getByRole('button', { name: '创建模块', exact: true }).click();
  await count(8);
  await page.getByLabel('提示词内容').fill('移动端填写内容');
  await page.getByLabel('连接到模块').selectOption('role');
  await page.getByRole('button', { name: '连接', exact: true }).click();
  const mobileState = await state();
  assert.ok(mobileState.edges.some((edge) => edge.source === mobileState.nodes.at(-1).id && edge.target === 'role'));
  checks.push('移动端创建、编辑和连接');
  await page.getByLabel('提示词内容').focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await count(8);
  assert.equal(await page.getByLabel('提示词内容').inputValue(), '');
  await page.getByLabel('提示词内容').fill('移动端填写内容');
  checks.push('文字编辑快捷键保持模块完整');

  await page.getByRole('button', { name: '导出 Prompt', exact: true }).click();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.getByRole('dialog').evaluate((element) => element.contains(document.activeElement)), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('dialog').evaluate((element) => element.contains(document.activeElement)), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 0);
  checks.push('弹窗键盘焦点与 Escape 关闭');

  await mkdir('.checks', { recursive: true });
  await writeFile('.checks/invalid-import.json', JSON.stringify({ version: 999, name: '无效文件' }));
  const beforeInvalidImport = await state();
  await page.locator('input[type="file"][accept*="json"]').setInputFiles('.checks/invalid-import.json');
  await page.getByRole('heading', { name: '文件导入失败' }).waitFor();
  assert.deepEqual(await state(), beforeInvalidImport);
  await page.getByLabel('关闭弹窗', { exact: true }).click();
  checks.push('无效导入显示错误并保留当前工作流');

  await page.getByLabel('关闭配置', { exact: true }).click();
  await page.getByRole('button', { name: '添加模块', exact: true }).click();
  await page.getByLabel('搜索模块').fill('项目审阅');
  assert.equal(await page.locator('.template-card').count(), 1);
  await page.getByLabel('移除已保存模块项目审阅指南', { exact: true }).click();
  assert.equal(await page.locator('.template-card').count(), 0);
  await page.getByLabel('清除搜索', { exact: true }).click();
  assert.equal(await page.locator('.template-card').count(), 10);
  await page.reload();
  await page.getByRole('button', { name: '添加模块', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: '添加项目审阅指南', exact: true }).count(), 0);
  checks.push('保存模块移除、搜索清空与刷新持久化');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  await mkdir('.checks', { recursive: true });
  await writeFile('.checks/interaction-report.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
  await server.close();
}
