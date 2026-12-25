import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProject, briefDocument, analysisSchema, projectDocumentsFor, exportedSymbols, moduleKey } from '../src/project-scan.js';
import { getInspirations, relatedModules } from '../src/inspirations.js';
import { groupLocally, targetCount, unitsOf } from '../src/module-groups.js';
import { buildMetaPrompt, emptyBrief, promptStyles } from '../src/meta-prompt.js';
import { initialWorkspace, parseWorkspace } from '../src/model.js';

const file = (path, text) => ({ path, text });
const shop = [
  file('package.json', JSON.stringify({ scripts: { test: 'vitest', build: 'vite build', postinstall: 'x' }, dependencies: { react: '^19' } })),
  file('pnpm-lock.yaml'), file('CLAUDE.md'), file('README.md', '# Shop\n\n在线商店 {{name}}。\n'),
  file('src/orders/index.ts', "/** 订单创建与查询 */\nimport { http } from '../shared/http';\nexport function createOrder() {}\nexport { a as findOrder, type Order };"),
  file('src/payment/index.ts', "import { http } from '@/shared/http.js';\nimport Stripe from 'stripe';\nexport class Payment {}"),
  file('src/users.ts', "import { http } from './shared/http';\nexport const users = 1;"),
  file('src/shared/http.ts', 'export const http = 1;'),
  file('tests/orders.test.ts', "import { createOrder } from '../src/orders';"),
  file('node_modules/react/index.js', 'export const ignored = 1;'),
];
const find = (analysis, path) => analysis.modules.find((module) => module.path === path);

test('识别模块、接口、依赖方向、测试与命令', () => {
  const analysis = analyzeProject('shop', shop);
  assert.deepEqual(analysis.modules.map((module) => module.path).sort(), ['src/orders', 'src/payment', 'src/shared', 'src/users.ts']);
  assert.deepEqual(find(analysis, 'src/orders').symbols, ['createOrder()', 'findOrder', 'Order']);
  assert.equal(find(analysis, 'src/orders').summary, '订单创建与查询');
  assert.deepEqual(find(analysis, 'src/orders').tests, ['tests/orders.test.ts']);
  assert.deepEqual(find(analysis, 'src/shared').usedBy.sort(), ['src/orders', 'src/payment', 'src/users.ts']);
  assert.deepEqual(find(analysis, 'src/payment').external, ['stripe']);
  assert.deepEqual(analysis.commands, ['pnpm run test', 'pnpm run build']);
  assert.deepEqual(analysis.guides, ['CLAUDE.md']);
  assert.deepEqual(analysisSchema.parse(JSON.parse(JSON.stringify(analysis))), analysis);
  assert.throws(() => analyzeProject('empty', [file('a.txt')]), /没有找到/);
});
test('Python、Go 与 Java 的项目内依赖', () => {
  const python = analyzeProject('py', [file('app/services/billing.py', '"""计费"""\nfrom app.models import user\nfrom . import tax\ndef charge(): pass\ndef _hidden(): pass'), file('app/services/tax.py', 'def rate(): pass'), file('app/models/__init__.py', ''), file('app/models/user.py', 'class User: pass')]);
  assert.deepEqual(find(python, 'app/services/billing.py').dependsOn.sort(), ['app/models', 'app/services/tax.py']);
  assert.deepEqual(find(python, 'app/services/billing.py').symbols, ['charge()']);
  assert.deepEqual(exportedSymbols('a.py', 'class A:\n    x = 1\n    def run(self): pass\n    def _no(self): pass\n\ndef b(): pass'), ['A（run）', 'b()']);
  const go = analyzeProject('go', [file('go.mod', 'module example.com/x\n\ngo 1.23\n'), file('cmd/api/main.go', 'package main\nimport (\n\t"net/http"\n\t"example.com/x/internal/store"\n)'), file('internal/store/store.go', 'package store\nfunc (s *Store) Get() {}\nfunc hidden() {}')]);
  assert.deepEqual(find(go, 'cmd/api').dependsOn, ['internal/store']);
  assert.deepEqual(find(go, 'internal/store').symbols, ['Get()']);
  const java = analyzeProject('java', [file('src/main/java/com/x/order/Order.java', 'import com.x.pay.Pay;\npublic class Order {}'), file('src/main/java/com/x/pay/Pay.java', 'public final class Pay {}')]);
  assert.equal(java.modules.length, 2);
  assert.equal(java.modules.flatMap((module) => module.dependsOn).length, 1);
  assert.deepEqual(exportedSymbols('a.rs', 'pub fn run() {}\nfn no() {}'), ['run']);
});
test('接口保留签名，常用接口优先，参考模块只写入简介', () => {
  assert.deepEqual(exportedSymbols('a.ts', 'export async function load(\n  id: string, // 编号\n  options = { a: 1 },\n) {}\nexport const pick = (x) => x;\nexport const LIMIT = (1 + 2);'), ['load(id: string, options = { a: 1 })', 'pick(x)', 'LIMIT']);
  assert.deepEqual(exportedSymbols('a.py', 'def run(\n    a: int,\n    *, b=1,\n) -> str:\n    pass\n'), ['run(a: int, *, b=1) -> str']);
  const analysis = analyzeProject('p', [file('src/lib.js', Array.from({ length: 8 }, (_, index) => `export function f${index}() {}`).join('\n')), file('src/a.js', "import { f7 } from './lib.js';\nf7();")]);
  assert.equal(find(analysis, 'src/lib.js').symbols[0], 'f7()');
  const content = projectDocumentsFor(analysis).find((item) => item.title === 'src/lib.js').content;
  assert.ok(content.includes('接口：f7()'));
  assert.ok(briefDocument(content).includes('- src/lib.js'));
  assert.ok(!/接口|被使用/.test(briefDocument(content)));
  assert.equal(briefDocument('手写内容'), '手写内容');
});
test('文件归并为少量功能模块，每个文件只出现一次', () => {
  const names = ['order-list', 'order-form', 'order-api', 'pay-form', 'pay-api', 'pay-log', 'user-api', 'user-form', 'user-list', 'app'];
  const analysis = analyzeProject('p', [file('src/http.js', 'export const http = 1;'), ...names.map((name) => file(`src/${name}.js`, `import { http } from './http.js';${name.endsWith('form') ? `\nimport './${name.replace('form', 'api')}.js';` : ''}`))]);
  const groups = groupLocally(analysis.modules);
  assert.ok(groups.length <= targetCount(analysis.modules.length) + 1);
  assert.deepEqual(groups.flatMap((group) => group.paths).sort(), analysis.modules.map((module) => module.path).sort());
  assert.deepEqual(groupLocally(analysis.modules), groups);
  const owner = (path) => groups.findIndex((group) => group.paths.includes(path));
  assert.equal(owner('src/order-form.js'), owner('src/order-api.js'));
  assert.notEqual(owner('src/order-form.js'), owner('src/pay-form.js'));
});
test('采用已有归类，汇总依赖，新文件进入未归类', () => {
  const analysis = { ...analyzeProject('shop', shop), insights: { summary: '', modules: {}, cost: null, groups: [{ name: '交易', description: '订单与支付', paths: ['src/orders', 'src/payment', 'src/deleted'] }, { name: '网络', description: '', paths: ['src/shared'] }] } };
  const units = unitsOf(analysis);
  assert.deepEqual(units.map((unit) => unit.path), ['交易', '网络', '未归类']);
  assert.deepEqual(units[0].dependsOn, ['网络']);
  assert.deepEqual(units[1].usedBy, ['交易', '未归类']);
  assert.deepEqual(units[2].files, ['src/users.ts']);
  const content = projectDocumentsFor(analysis)[1].content;
  for (const part of ['功能模块：交易', '模块说明：订单与支付', '- src/orders', '接口：createOrder()']) assert.ok(content.includes(part), part);
});
test('扫描文字不会变成变量，灵感基于实际依赖', () => {
  const analysis = analyzeProject('shop', shop);
  const documents = projectDocumentsFor(analysis);
  assert.equal(documents.length, 5);
  assert.ok(!documents.some((item) => item.content.includes('{{')));
  assert.deepEqual(getInspirations(analysis).map((idea) => idea.id), ['gateway:src/payment']);
  const bridge = getInspirations(analysis, [moduleKey('src/orders'), moduleKey('src/payment')])[0];
  assert.match(bridge.id, /^bridge:/);
  assert.ok(!getInspirations(analysis, [moduleKey('src/orders'), moduleKey('src/shared')]).some((idea) => idea.id.startsWith('bridge:')));
});
test('拆分大型 Python 包，识别文档命令、扩展点与项目记录的限制', () => {
  const names = ['errors', 'service', 'store', 'jobs', 'logs', 'web'];
  const analysis = analyzeProject('runner', [
    file('README.md', '# R\n\n说明。\n\n## 流程\n\n```text\nA -> B\n```\n\n```sh\npython tools/run_tests.py  # 全部\npython -m runner start\n```\n\n## 当前限制\n\n- 不支持多轮；`codex` 不能中止。\n- [x] 已完成\n\n## 其他\n\n- 无关内容'),
    file('runner/__init__.py', ''), ...names.map((name) => file(`runner/${name}.py`, `"""${name}"""\nfrom .errors import (\n    E,  # 说明\n)\nimport json\n`)),
    file('runner/executors/__init__.py', 'from .codex import C\nfrom .docker import D'), file('runner/executors/base.py', 'class Base: pass'), file('runner/executors/codex.py', 'from .base import Base'), file('runner/executors/docker.py', 'from .base import Base'),
    file('design.md'),
  ]);
  assert.ok(names.every((name) => find(analysis, `runner/${name}.py`)));
  assert.deepEqual(find(analysis, 'runner/web.py').external, []);
  assert.deepEqual(find(analysis, 'runner/web.py').dependsOn, ['runner/errors.py']);
  assert.deepEqual(find(analysis, 'runner/executors').extension.implementations, ['runner/executors/codex.py', 'runner/executors/docker.py']);
  assert.deepEqual(analysis.commands, ['python tools/run_tests.py']);
  assert.deepEqual(analysis.gaps.map((gap) => gap.text), ['不支持多轮', 'codex 不能中止']);
  assert.deepEqual(analysis.documents, ['design.md']);
  const ideas = getInspirations(analysis);
  assert.deepEqual(ideas.map((idea) => idea.id), ['gap:不支持多轮', 'gap:codex 不能中止', 'extend:runner/executors']);
  assert.ok(Object.hasOwn(ideas[1].relations, moduleKey('runner/executors')));
  assert.deepEqual(relatedModules('修改 store 与 web 页面', analysis.modules).map((module) => module.path).sort(), ['runner/store.py', 'runner/web.py']);
});
test('元提示词包含需求、关系、风格与待确认信息', () => {
  const [, first] = projectDocumentsFor(analyzeProject('shop', shop));
  const workspace = initialWorkspace();
  assert.throws(() => buildMetaPrompt(workspace), /目标/);
  const { key, ...data } = first;
  workspace.nodes.push({ id: 'doc', type: 'prompt', position: { x: 0, y: 0 }, data: { ...data, templateKey: key } });
  workspace.brief = { ...emptyBrief, name: 'src/billing', goal: '计算账单', constraints: '- 不增加依赖', relations: { [key]: 'upstream' }, agent: 'codex', styleNotes: '注释使用中文' };
  const output = buildMetaPrompt(workspace);
  for (const text of ['在 shop 中实现「src/billing」', '计算账单', `上游 · 提供输入：${data.title}`, 'AGENTS.md', '- 不增加依赖', '注释使用中文', '输入的来源与格式', '功能模块：']) assert.ok(output.includes(text), text);
  assert.ok(!output.includes('产品设计师'));
  const unnamed = (relation) => buildMetaPrompt({ ...workspace, brief: { ...workspace.brief, name: '', relations: { [key]: relation } } });
  assert.ok(unnamed('reference').includes('代码放在哪里'));
  assert.ok(!unnamed('modify').includes('代码放在哪里'));
  workspace.brief.includeOthers = true;
  assert.ok(buildMetaPrompt(workspace).includes('产品设计师'));
  const variants = Object.keys(promptStyles).map((style) => buildMetaPrompt({ ...workspace, brief: { ...workspace.brief, style } }));
  assert.equal(new Set(variants).size, 5);
  assert.deepEqual(parseWorkspace(JSON.stringify(workspace)), workspace);
});
