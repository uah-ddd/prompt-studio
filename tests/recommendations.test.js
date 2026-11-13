import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { initialWorkspace, makeNode, parseWorkspace, compile, orderedNodes } from '../src/model.js';
import { projectDocuments } from '../src/project-documents.js';
import { getRecommendations, acceptRecommendation } from '../src/recommendations.js';

test('项目文档可直接编译并保留文件来源', async () => {
  for (const template of projectDocuments) {
    for (const path of template.document.references) await access(path);
    const workspace = { version: 1, name: '项目文档', nodes: [makeNode(template.key, { x: 0, y: 0 })], edges: [], values: {} };
    assert.ok(compile(workspace).includes('参考文件：'));
    const data = JSON.parse(compile(workspace, 'json'));
    assert.deepEqual(data.blocks[0].document, template.document);
    assert.deepEqual(parseWorkspace(JSON.stringify(workspace)), workspace);
  }
});
test('建议根据任务选择项目文档并保留原因', () => {
  const workspace = { version: 1, name: 'Prompt Studio', nodes: [makeNode('constraints', { x: 0, y: 0 })], edges: [], values: {}, intent: '修复手机交互和导出数据' };
  const recommendations = getRecommendations(workspace);
  for (const key of ['studio-overview', 'studio-interaction', 'studio-data', 'studio-validation']) assert.ok(recommendations.some((item) => item.key === key && item.reason));
  assert.ok(!recommendations.some((item) => item.key === 'studio-architecture'));
  workspace.intent = '重构 React 组件';
  assert.ok(getRecommendations(workspace).some((item) => item.key === 'studio-architecture'));
  workspace.name = '菜谱项目';
  assert.ok(!getRecommendations(workspace).some((item) => item.template.document));
});
test('采纳建议插入输出格式之前，保留原有依赖且禁止重复采纳', () => {
  const workspace = initialWorkspace();
  const next = acceptRecommendation(workspace, 'studio-overview', 'accepted');
  assert.equal(next.nodes.length, workspace.nodes.length + 1);
  assert.ok(next.edges.some((edge) => edge.source === 'task' && edge.target === 'accepted'));
  assert.ok(next.edges.some((edge) => edge.source === 'accepted' && edge.target === 'format'));
  assert.equal(orderedNodes(next.nodes, next.edges).at(-1).id, 'format');
  assert.ok(!getRecommendations(next).some((item) => item.key === 'studio-overview'));
  assert.throws(() => acceptRecommendation(next, 'studio-overview'), /不适用/);
  assert.ok(compile(next).includes('项目名称：Prompt Studio'));
  assert.equal(workspace.nodes.length, 4);
});
test('建议模块为可编辑提示词，恢复工作流后保持身份与任务描述', () => {
  const workspace = { ...initialWorkspace(), intent: '完善交互设计' };
  const accepted = acceptRecommendation(workspace, 'advice-acceptance');
  accepted.nodes.at(-1).data.content = '本次验收需要验证完整导出内容。';
  const restored = parseWorkspace(JSON.stringify(accepted));
  assert.equal(restored.intent, '完善交互设计');
  assert.equal(restored.nodes.at(-1).data.kind, 'suggestion');
  assert.ok(compile(restored).includes('本次验收需要验证完整导出内容。'));
  assert.ok(!getRecommendations(restored).some((item) => item.key === 'advice-acceptance'));
});
test('空白工作流建议可接受，多个末尾模块接入后仍无循环', () => {
  const empty = { version: 1, name: '新工作流', nodes: [], edges: [], values: {} };
  const withRole = acceptRecommendation(empty, 'role');
  const withTask = acceptRecommendation(withRole, 'task');
  const withOutput = acceptRecommendation(withTask, 'format');
  assert.equal(withOutput.edges.length, 2);
  assert.equal(orderedNodes(withOutput.nodes, withOutput.edges).length, 3);
  const branch = initialWorkspace();
  branch.nodes = branch.nodes.filter((node) => node.id !== 'format');
  branch.edges = [];
  const next = acceptRecommendation(branch, 'studio-overview');
  assert.equal(next.edges.length, 3);
  assert.equal(orderedNodes(next.nodes, next.edges).at(-1).data.templateKey, 'studio-overview');
});
test('旧工作流仍可导入并识别已经存在的模板', () => {
  const workspace = initialWorkspace();
  workspace.nodes.forEach((node) => { delete node.data.templateKey; });
  const restored = parseWorkspace(JSON.stringify(workspace));
  assert.ok(!getRecommendations(restored).some((item) => item.key === 'task' || item.key === 'format'));
});
