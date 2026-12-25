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
const slot = (page, name) => page.getByRole('region', { name: `${name}投放区`, exact: true });
const node = (page, path) => page.locator(`[data-module="${path}"]`);
const preview = async (page) => { await page.getByRole('tab', { name: '预览', exact: true }).click(); const text = await page.getByLabel('元提示词预览', { exact: true }).textContent(); await page.getByRole('tab', { name: '编排', exact: true }).click(); return text; };

try {
  // 不支持目录选择接口的浏览器使用文件输入。
  let page = await open(() => { delete window.showDirectoryPicker; });
  assert.equal(await button(page, '复制提示词').isDisabled(), true);
  const choosing = page.waitForEvent('filechooser');
  await button(page, '或选择本地文件夹').click();
  await (await choosing).setFiles(root);
  await node(page, 'src/orders').waitFor();
  assert.equal(await page.locator('.graph-node').count(), 4);
  assert.equal(await page.getByText('junk').count(), 0);
  assert.equal(await page.locator('.react-flow__edge').count(), 2);
  checks.push('选择文件夹生成知识图谱，忽略依赖目录');

  await node(page, 'src/orders').dragTo(slot(page, '上游'));
  await node(page, 'src/payment').dragTo(slot(page, '下游'));
  await node(page, 'src/shared').dragTo(page.getByRole('heading', { name: '提示词工作区', exact: true }));
  assert.equal(await slot(page, '上游').locator('.chip').textContent(), 'src/orders');
  assert.equal(await slot(page, '下游').locator('.chip').textContent(), 'src/payment');
  assert.equal(await slot(page, '参考').locator('.chip').textContent(), 'src/shared');
  await slot(page, '参考').locator('.chip').dragTo(slot(page, '需要修改'));
  assert.equal(await slot(page, '需要修改').locator('.chip').textContent(), 'src/shared');
  assert.equal(await slot(page, '参考').locator('.chip').count(), 0);
  await button(page, '撤销').click();
  assert.equal(await slot(page, '参考').locator('.chip').count(), 1);
  await button(page, '重做').click();
  await button(page, '移出src/shared').click();
  assert.equal(await page.locator('.chip').count(), 2);
  assert.equal(await page.locator('.graph-node.in-prompt').count(), 2);
  checks.push('从图谱拖入投放区、在区域间移动、移出、撤销与重做');

  await page.getByLabel('开发目标', { exact: true }).fill('为订阅业务计算账单');
  await page.getByRole('button', { name: /^采用灵感连接/ }).click();
  let text = await preview(page);
  for (const part of ['为订阅业务计算账单', '建立中间模块', '上游 · 提供输入：src/orders', '下游 · 使用结果：src/payment', 'createOrder', 'CLAUDE.md']) assert.ok(text.includes(part), part);
  await button(page, '测试先行').click();
  await page.getByLabel('目标工具', { exact: true }).selectOption('codex');
  text = await preview(page);
  assert.match(text, /AGENTS\.md[\s\S]*确认测试因功能缺失而失败/);
  await button(page, '复制提示词').click();
  await button(page, '已复制').waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), text);
  const downloading = page.waitForEvent('download');
  await button(page, '下载提示词').click();
  await (await downloading).saveAs(resolve('.checks/module.prompt.md'));
  assert.equal(await readFile('.checks/module.prompt.md', 'utf8'), text);
  checks.push('灵感补充需求、切换风格与工具、复制和下载');

  await node(page, 'src/shared').click();
  const details = page.getByRole('complementary', { name: '模块详情', exact: true });
  await details.getByRole('button', { name: 'src/orders', exact: true }).click();
  await details.getByRole('heading', { name: 'src/orders', exact: true }).waitFor();
  await button(page, '将src/orders设为需要修改').click();
  assert.equal(await slot(page, '需要修改').locator('.chip').textContent(), 'src/orders');
  await button(page, '关闭模块详情').click();
  await page.getByLabel('搜索模块', { exact: true }).fill('payment');
  assert.equal(await page.locator('.graph-node.match').count(), 1);
  await button(page, '清除搜索').click();
  checks.push('模块详情、沿依赖跳转、设置关系与搜索');

  text = await preview(page);
  await page.reload();
  await node(page, 'src/orders').waitFor();
  assert.equal(await preview(page), text);
  for (const width of [1920, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `width ${width}`);
  }
  await page.waitForTimeout(300);
  await button(page, '加入src/shared').click();
  await page.getByRole('button', { name: /^提示词\s*3$/ }).click();
  assert.equal(await slot(page, '参考').locator('.chip').textContent(), 'src/shared');
  await page.locator('.bar').getByRole('button', { name: '撤销' }).click();
  await page.context().close();
  checks.push('刷新恢复、不同窗口宽度与手机点按加入');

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
  const choose = button(page, '或选择本地文件夹');
  await choose.click();
  await choose.click();
  await page.locator('.connect').getByRole('alert').filter({ hasText: '没有找到可分析的源代码文件' }).waitFor();
  await choose.click();
  await page.locator('.project', { hasText: '3 个功能模块' }).waitFor();
  await page.context().close();
  checks.push('目录句柄扫描、取消选择与空目录提示');

  page = await open(() => {});
  await page.getByLabel('项目路径', { exact: true }).fill(root);
  await button(page, '快速扫描').click();
  await node(page, 'src/orders').dragTo(slot(page, '上游'));
  await button(page, '智能归类').click();
  await page.getByText('已按功能归类').waitFor();
  assert.equal(await button(page, '智能归类').count(), 0);
  assert.deepEqual(await page.locator('.graph-node:not(.overview) .graph-title strong').allTextContents(), ['交易流程', '基础能力']);
  assert.equal(await slot(page, '上游').locator('.chip').textContent(), '交易流程');
  await node(page, '交易流程').click();
  assert.equal(await page.locator('.graph-details .file').count(), 2);
  await page.locator('.graph-details .file', { hasText: 'src/orders' }).locator('summary').click();
  await page.locator('.graph-details').getByText('createOrder()').waitFor();
  await button(page, '关闭模块详情').click();
  assert.match(await page.locator('.composer-foot .count').textContent(), /填写需求/);
  const goal = page.getByLabel('开发目标', { exact: true });
  const recommend = button(page, '推荐相关模块');
  assert.equal(await recommend.count(), 0);
  await goal.fill('触发等待');
  await recommend.click();
  await page.getByRole('button', { name: /正在挑选模块/ }).click();
  await recommend.waitFor();
  await page.waitForTimeout(500);
  await goal.fill('触发失败');
  errors.length = 0;
  await recommend.click();
  await page.locator('.toast.error', { hasText: '模拟的登录失效' }).waitFor();
  assert.ok(errors.every((message) => message.includes('400')));
  errors.length = 0;
  await goal.fill('支持订阅');
  await recommend.click();
  const picks = page.getByRole('region', { name: '推荐模块', exact: true });
  await picks.getByText('复用请求').waitFor();
  assert.equal(await picks.locator('article').count(), 1);
  await picks.getByRole('button', { name: '全部加入', exact: true }).click();
  assert.equal(await slot(page, '参考').locator('.chip').textContent(), '基础能力');
  const enriched = await preview(page);
  for (const part of ['支持订阅', '上游 · 提供输入：交易流程', '模块说明：管理订单与支付', '- src/orders：管理订单的创建', 'createOrder()', '- src/shared：封装请求']) assert.ok(enriched.includes(part), part);
  assert.ok(!enriched.includes('src/shared/http.ts'));
  assert.match(await page.locator('.composer-foot .count').textContent(), /约 .* tokens/);
  await page.reload();
  await node(page, '交易流程').waitFor();
  assert.equal(await preview(page), enriched);
  await page.context().close();
  checks.push('按功能归类、保留已选内容、按需求推荐模块、取消与失败提示、token 估算');

  page = await open(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('prompt-studio-workspace-v1', '{损坏'); } });
  await page.getByRole('region', { name: '数据恢复提示', exact: true }).waitFor();
  await page.getByRole('link', { name: '流程编辑器', exact: true }).click();
  await page.locator('.react-flow').waitFor();
  await page.getByRole('link', { name: '返回知识图谱', exact: true }).click();
  await page.locator('.composer').waitFor();
  await page.context().close();
  checks.push('损坏数据仍能启动，两个界面可以往返');
  assert.deepEqual(errors, []);
  await writeFile('.checks/develop-report.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
  await server.close();
}
