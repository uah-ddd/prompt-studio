import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, compile, variableNames, parseWorkspace } from '../src/model.js';
import { entriesFor, withEntries, entrySuggestions } from '../src/entries.js';

test('已有正文完整保留为一个可编辑词条', () => {
  const workspace = initialWorkspace();
  const node = workspace.nodes[0];
  const original = compile(workspace);
  node.data = withEntries(node.data, entriesFor(node));
  assert.equal(compile(workspace), original);
  assert.equal(node.data.entries.length, 1);
});
test('关闭词条不参与导出与变量要求，恢复后完整保留', () => {
  const workspace = initialWorkspace();
  const node = workspace.nodes[0];
  const entries = [...entriesFor(node), { id: 'extra', title: '参考要求', enabled: false, content: '独立内容 {{extra_value}}' }];
  node.data = withEntries(node.data, entries);
  assert.ok(!compile(workspace).includes('独立内容'));
  assert.ok(!variableNames([node]).includes('extra_value'));
  const restored = parseWorkspace(JSON.stringify(workspace));
  assert.equal(restored.nodes[0].data.entries[1].content, '独立内容 {{extra_value}}');
  restored.nodes[0].data = withEntries(restored.nodes[0].data, entries.map((entry) => ({ ...entry, enabled: true })));
  assert.throws(() => compile(restored), /extra_value/);
  restored.values.extra_value = '完整结果';
  assert.ok(compile(restored).includes('独立内容 完整结果'));
});
test('词条顺序与删除直接影响导出', () => {
  const workspace = initialWorkspace();
  const node = workspace.nodes[0];
  const entries = [{ id: 'a', title: '前提', content: '第一段内容', enabled: true }, { id: 'b', title: '要求', content: '第二段内容', enabled: true }];
  node.data = withEntries(node.data, entries.toReversed());
  assert.ok(compile(workspace).indexOf('第二段内容') < compile(workspace).indexOf('第一段内容'));
  node.data = withEntries(node.data, [entries[0]]);
  assert.ok(!compile(workspace).includes('第二段内容'));
});
test('词条建议仅针对当前模块，采纳后不重复推荐', () => {
  const node = initialWorkspace().nodes[0];
  const suggestion = entrySuggestions(node).find((item) => item.key === 'verification');
  assert.ok(suggestion);
  node.data = withEntries(node.data, [...entriesFor(node), { id: 'verification', templateKey: suggestion.key, title: suggestion.title, content: suggestion.content, enabled: true }]);
  assert.ok(!entrySuggestions(node).some((item) => item.key === suggestion.key));
});
test('导入拒绝不一致正文与重复词条 ID', () => {
  const workspace = initialWorkspace();
  const node = workspace.nodes[0];
  node.data.entries = entriesFor(node);
  node.data.content = '内容不一致';
  assert.throws(() => parseWorkspace(JSON.stringify(workspace)), /不一致/);
  node.data = withEntries(node.data, [node.data.entries[0], node.data.entries[0]]);
  assert.throws(() => parseWorkspace(JSON.stringify(workspace)), /ID 重复/);
});
