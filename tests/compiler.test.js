import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, makeNode, compile, orderedNodes, parseWorkspace, variableNames, arrangeNodes, workspaceIssues } from '../src/model.js';

test('连接决定顺序，变量完整替换，使用说明保留', () => {
  const workspace = initialWorkspace();
  assert.deepEqual(orderedNodes(workspace.nodes, workspace.edges).map((node) => node.id), ['role', 'project', 'task', 'format']);
  const output = compile(workspace);
  assert.ok(output.indexOf('## 2. 项目背景') < output.indexOf('## 3. 任务目标'));
  assert.ok(output.includes('围绕 Prompt Studio 的目标'));
  assert.ok(output.includes('使用说明：'));
  assert.ok(!output.includes('{{'));
});
test('并行连接与独立模块都完整导出', () => {
  const workspace = initialWorkspace();
  workspace.edges = [{ id: 'a', source: 'role', target: 'format' }, { id: 'b', source: 'project', target: 'format' }];
  const result = JSON.parse(compile(workspace, 'json'));
  assert.equal(result.blocks.length, 4);
  assert.equal(result.blocks.at(-1).id, 'format');
});
test('循环、无效引用与重复 ID 立即报错', () => {
  const workspace = initialWorkspace();
  assert.throws(() => orderedNodes(workspace.nodes, [...workspace.edges, { id: 'cycle', source: 'format', target: 'role' }]), /循环/);
  assert.throws(() => orderedNodes(workspace.nodes, [{ id: 'bad', source: 'missing', target: 'role' }]), /不存在/);
  assert.throws(() => orderedNodes([...workspace.nodes, workspace.nodes[0]], []), /ID 重复/);
});
test('缺少变量和空白正文禁止导出', () => {
  const workspace = initialWorkspace();
  workspace.values.project_name = '';
  assert.throws(() => compile(workspace), /project_name/);
  workspace.values.project_name = '测试项目';
  workspace.nodes[0].data.content = ' ';
  assert.throws(() => compile(workspace), /正文/);
});
test('资源地址、说明和正文进入导出内容', () => {
  const node = makeNode('docs', { x: 0, y: 0 });
  node.data.source = 'https://example.com/docs';
  const workspace = { version: 1, name: '资源组合', nodes: [node], edges: [], values: { reference_notes: '项目提供的参考内容' } };
  const result = JSON.parse(compile(workspace, 'json'));
  assert.equal(result.blocks[0].source, node.data.source);
  assert.ok(result.blocks[0].content.includes('项目提供的参考内容'));
  node.data.source = 'invalid-url';
  assert.throws(() => compile(workspace), /资源地址/);
});
test('工作流导入验证文件结构并保留编辑数据', () => {
  const workspace = initialWorkspace();
  assert.deepEqual(parseWorkspace(JSON.stringify(workspace)), workspace);
  assert.throws(() => parseWorkspace('{broken'));
  assert.throws(() => parseWorkspace(JSON.stringify({ version: 4 })));
  assert.deepEqual(variableNames(workspace.nodes), ['project_name', 'feature_name']);
});
test('未完成的编辑可以保存恢复，导出检查必填内容', () => {
  const workspace = initialWorkspace();
  workspace.name = '';
  workspace.nodes[0].data.title = '';
  workspace.nodes[0].data.source = 'https://';
  const restored = parseWorkspace(JSON.stringify(workspace));
  assert.deepEqual(restored, workspace);
  assert.throws(() => compile(restored), /工作流名称/);
});
test('自动排列保持连接顺序并使模块位置互不重叠', () => {
  const workspace = initialWorkspace();
  workspace.nodes.push(makeNode('guide', { x: 0, y: 0 }, 'guide'));
  const arranged = arrangeNodes(workspace.nodes, workspace.edges);
  assert.equal(new Set(arranged.map((node) => `${node.position.x}:${node.position.y}`)).size, arranged.length);
  for (const edge of workspace.edges) assert.ok(arranged.find((node) => node.id === edge.source).position.x < arranged.find((node) => node.id === edge.target).position.x);
  assert.equal(compile({ ...workspace, nodes: arranged }), compile(workspace));
});
test('检查提示包含准确的模块和变量定位信息', () => {
  const workspace = initialWorkspace();
  assert.deepEqual(workspaceIssues(workspace), []);
  workspace.nodes[0].data.title = '';
  workspace.values.project_name = '';
  const issues = workspaceIssues(workspace);
  assert.ok(issues.some((issue) => issue.nodeId === 'role' && issue.field === 'title'));
  assert.ok(issues.some((issue) => issue.key === 'project_name'));
});
