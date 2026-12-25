import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStored, listRecoveries } from '../src/storage.js';
import { initialWorkspace, makeNode, compile, workspaceIssues, resolveValues, arrangeNodes, capacityError, MAX_NODES, MAX_EDGES } from '../src/model.js';

function memoryStorage(initial = {}, full = false) {
  const data = new Map(Object.entries(initial));
  return {
    get length() { return data.size; }, key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { if (full) throw new Error('QuotaExceededError'); data.set(key, value); },
  };
}

test('正常与空白保存不产生备份', () => {
  const storage = memoryStorage({ a: '{"x":1}' });
  assert.deepEqual(loadStored(storage, 'a', JSON.parse, () => null), { value: { x: 1 }, writable: true });
  assert.equal(loadStored(storage, 'b', JSON.parse, () => 'default').value, 'default');
  assert.deepEqual(listRecoveries(storage, ['a', 'b']), []);
});
test('损坏保存使用默认内容，备份原始数据且不重复备份', () => {
  const storage = memoryStorage({ a: '{broken' });
  for (let i = 0; i < 2; i += 1) assert.deepEqual(loadStored(storage, 'a', JSON.parse, () => 'default'), { value: 'default', writable: true });
  assert.deepEqual(listRecoveries(storage, ['a']).map((item) => item.raw), ['{broken']);
  storage.setItem('a', '{another');
  loadStored(storage, 'a', JSON.parse, () => 'default');
  assert.deepEqual(listRecoveries(storage, ['a']).map((item) => item.raw).sort(), ['{another', '{broken']);
});
test('备份写入失败时禁止覆盖，存储不可访问时仍能启动', () => {
  const storage = memoryStorage({ a: '{broken' }, true);
  assert.equal(loadStored(storage, 'a', JSON.parse, () => 'default').writable, false);
  assert.equal(storage.getItem('a'), '{broken');
  const blocked = { getItem() { throw new Error('SecurityError'); }, get length() { throw new Error('SecurityError'); } };
  assert.equal(loadStored(blocked, 'a', JSON.parse, () => 'default').value, 'default');
  assert.deepEqual(listRecoveries(blocked, ['a']), []);
});
test('同名变量默认值按连接顺序选取，检查、排列与导出一致', () => {
  const late = makeNode('role', { x: 0, y: 0 }, 'late');
  const early = makeNode('project', { x: 0, y: 0 }, 'early');
  late.data.variables.project_name = '';
  early.data.variables.project_name = '前置默认值';
  const workspace = { version: 1, name: '默认值', nodes: [late, early], edges: [{ id: 'e', source: 'early', target: 'late' }], values: {} };
  assert.equal(resolveValues(workspace).project_name, '前置默认值');
  assert.deepEqual(workspaceIssues(workspace), []);
  assert.equal(JSON.parse(compile(workspace, 'json')).variables.project_name, '前置默认值');
  assert.equal(compile({ ...workspace, nodes: arrangeNodes(workspace.nodes, workspace.edges) }), compile(workspace));
});
test('与内置属性同名的变量按普通变量处理', () => {
  const workspace = initialWorkspace();
  workspace.nodes[0].data.content = '{{constructor}} {{toString}} {{__proto__}}';
  assert.deepEqual(workspaceIssues(workspace).map((issue) => issue.key), ['constructor', 'toString', '__proto__']);
  assert.throws(() => compile(workspace), /请填写变量：constructor/);
  workspace.values = { ...workspace.values, ['constructor']: 'A', ['toString']: 'B', ['__proto__']: 'C' };
  assert.ok(compile(workspace).includes('A B C'));
});
test('数量上限只阻止继续增加', () => {
  const size = (nodes, edges = 0) => ({ nodes: Array(nodes), edges: Array(edges) });
  assert.equal(capacityError(size(MAX_NODES - 1), size(MAX_NODES)), '');
  assert.match(capacityError(size(MAX_NODES), size(MAX_NODES + 1)), /200 个模块/);
  assert.match(capacityError(size(5, MAX_EDGES), size(5, MAX_EDGES + 1)), /1000 条连接/);
  assert.equal(capacityError(size(MAX_NODES + 5), size(MAX_NODES + 4)), '');
});
