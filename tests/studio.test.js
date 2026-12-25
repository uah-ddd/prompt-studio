import test from 'node:test';
import assert from 'node:assert/strict';
import { NODE_HEIGHT, NODE_WIDTH, buildGraph, neighbours } from '../src/knowledge-graph.js';
import { addItems, applyIdea, itemsOf, relationOf, removeItem, syncDocuments } from '../src/prompt-items.js';
import { buildMetaPrompt } from '../src/meta-prompt.js';
import { parseWorkspace } from '../src/model.js';

const project = (names, links) => ({ modules: names.map((path) => ({ path, files: [path], dependsOn: links.filter(([from]) => from === path).map(([, to]) => to), usedBy: links.filter(([, to]) => to === path).map(([from]) => from) })) });
const blank = () => ({ version: 1, name: '任务', nodes: [], edges: [], values: {} });
const doc = (key, content = key) => ({ key, kind: 'knowledge', title: key, description: '', content, usage: '', variables: {}, source: '', document: { project: 'p', references: [], section: 's' } });
const documents = [doc('project:module:a'), doc('project:module:b')];

test('图谱从入口到基础模块排列，循环依赖不会中断，节点互不重叠', () => {
  const names = Array.from({ length: 30 }, (_, index) => `src/m${index}.js`);
  const graph = buildGraph(project(names, [...names.slice(1).map((path) => [names[0], path]), [names[1], names[2]], [names[2], names[1]]]));
  assert.equal(graph.nodes.length, 31);
  assert.equal(graph.edges.length, 31);
  for (const [index, a] of graph.nodes.entries()) for (const b of graph.nodes.slice(index + 1)) assert.ok(Math.abs(a.position.x - b.position.x) >= NODE_WIDTH || Math.abs(a.position.y - b.position.y) >= NODE_HEIGHT, `${a.key} ${b.key}`);
  const chain = buildGraph(project(['c.js', 'a.js', 'b.js'], [['a.js', 'b.js'], ['b.js', 'c.js']]), 1);
  const y = (path) => chain.nodes.find((node) => node.path === path).position.y;
  assert.ok(y('a.js') < y('b.js') && y('b.js') < y('c.js'));
  assert.deepEqual([...neighbours(chain.edges, 'project:module:b.js').uses], ['project:module:c.js']);
  assert.deepEqual([...neighbours(chain.edges, 'project:module:b.js').usedBy], ['project:module:a.js']);
});
test('省略未收录模块的连线', () => {
  const graph = buildGraph(project(['x/index.js', 'y/index.js'], [['x/index.js', 'missing.js']]));
  assert.equal(graph.edges.length, 0);
});
test('拖入、改变关系与移出模块决定提示词内容', () => {
  let workspace = addItems(blank(), documents, { 'project:module:a': 'upstream' }, { goal: '目标' });
  assert.ok(buildMetaPrompt(workspace).includes('上游 · 提供输入：project:module:a'));
  assert.ok(!buildMetaPrompt(workspace).includes('project:module:b'));
  workspace = addItems(workspace, documents, { 'project:module:a': 'modify' });
  assert.equal(workspace.nodes.length, 1);
  assert.equal(relationOf(workspace, 'project:module:a'), 'modify');
  assert.deepEqual(parseWorkspace(JSON.stringify(workspace)), workspace);
  workspace = removeItem(workspace, workspace.nodes[0].id);
  assert.equal(itemsOf(workspace).length, 0);
  assert.equal(relationOf(workspace, 'project:module:a'), 'reference');
});
test('采用灵感保留已填写内容与已指定的关系', () => {
  const workspace = applyIdea(addItems(blank(), documents, { 'project:module:a': 'modify' }, { goal: '原目标', name: '原名称' }), documents, { patch: { goal: '新方向', name: '新名称', inputs: '订单' }, relations: { 'project:module:a': 'reference', 'project:module:b': 'downstream' } });
  assert.equal(workspace.brief.goal, '原目标\n\n新方向');
  assert.equal(workspace.brief.name, '原名称');
  assert.equal(workspace.brief.inputs, '订单');
  assert.deepEqual(workspace.brief.relations, { 'project:module:a': 'modify', 'project:module:b': 'downstream' });
});
test('重新分析刷新未修改的文档，更换项目时移出旧文档', () => {
  const workspace = addItems(blank(), documents, { 'project:module:a': 'modify', 'project:module:b': 'upstream' }, { goal: '目标' });
  workspace.nodes[1].data.content = '手动修改';
  const next = [doc('project:module:a', '新内容'), doc('project:module:b', '新内容')];
  assert.deepEqual(syncDocuments(workspace, documents, next, true).nodes.map((node) => node.data.content), ['新内容', '手动修改']);
  const files = (key, references) => ({ ...doc(key, key), document: { project: 'p', references, section: 's' } });
  const old = [files('project:module:x', ['1.js', '2.js']), files('project:module:y', ['3.js'])];
  const regrouped = syncDocuments(addItems(blank(), old, { 'project:module:x': 'modify', 'project:module:y': 'upstream' }), old, [files('project:module:交易', ['1.js', '2.js', '3.js'])], true);
  assert.deepEqual(regrouped.nodes.map((node) => node.data.title), ['project:module:交易']);
  assert.deepEqual(regrouped.brief.relations, { 'project:module:交易': 'modify' });
  const changed = syncDocuments(workspace, documents, next, false);
  assert.equal(changed.nodes.length, 0);
  assert.equal(changed.brief.goal, '目标');
});
