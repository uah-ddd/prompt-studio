import { briefOf, nodeKey } from './meta-prompt.js';

// 提示词工作区的内容仍保存在工作流中，与流程编辑器和导出文件共用同一格式。
export function documentNode({ key, ...data }, position, id = crypto.randomUUID()) {
  return { id, type: 'prompt', position, data: { ...structuredClone(data), templateKey: key } };
}

export const itemsOf = (workspace) => workspace.nodes.filter((node) => node.data.document);
export function relationOf(workspace, key) {
  const { relations } = briefOf(workspace);
  return Object.hasOwn(relations, key) ? relations[key] : 'reference';
}

export function addItems(workspace, documents, relations, patch = {}) {
  const present = new Set(workspace.nodes.map(nodeKey));
  const left = workspace.nodes.length ? Math.min(...workspace.nodes.map((node) => node.position.x)) : 40;
  const top = workspace.nodes.length ? Math.max(...workspace.nodes.map((node) => node.position.y)) + 155 : 70;
  const added = documents.filter((item) => Object.hasOwn(relations, item.key) && !present.has(item.key)).map((item, index) => documentNode(item, { x: left + index * 260, y: top }));
  const brief = briefOf(workspace);
  return { ...workspace, nodes: [...workspace.nodes, ...added], brief: { ...brief, ...patch, relations: { ...brief.relations, ...relations } } };
}

export function removeItem(workspace, id) {
  const node = workspace.nodes.find((item) => item.id === id);
  if (!node) return workspace;
  const brief = briefOf(workspace);
  const { [nodeKey(node)]: _, ...relations } = brief.relations;
  return { ...workspace, nodes: workspace.nodes.filter((item) => item.id !== id), edges: workspace.edges.filter((edge) => edge.source !== id && edge.target !== id), brief: { ...brief, relations } };
}

// 采用灵感时补充需求，不覆盖已经填写的内容和已经指定的关系。
export function applyIdea(workspace, documents, { patch, relations }) {
  const brief = briefOf(workspace);
  const keep = (field) => brief[field].trim() ? brief[field] : patch[field] ?? '';
  return addItems(workspace, documents, { ...relations, ...Object.fromEntries(Object.entries(brief.relations).filter(([key]) => Object.hasOwn(relations, key))) }, { name: keep('name'), inputs: keep('inputs'), outputs: keep('outputs'), goal: brief.goal.trim() ? `${brief.goal.trimEnd()}\n\n${patch.goal}` : patch.goal });
}

// 重新分析后更新工作区：同一项目刷新未经手动修改的文档；更换项目时移出旧项目的文档。
export function syncDocuments(workspace, previous, next, sameProject) {
  const before = new Map(previous.map((item) => [item.key, item]));
  const after = new Map(next.map((item) => [item.key, item]));
  const scanned = (node) => node.data.document && nodeKey(node).startsWith('project:');
  if (!sameProject) return workspace.nodes.filter(scanned).reduce((current, node) => removeItem(current, node.id), workspace);
  const brief = briefOf(workspace);
  const relations = { ...brief.relations };
  const nodes = [];
  for (const node of workspace.nodes) {
    const key = nodeKey(node);
    const edited = node.data.entries || !before.has(key) || node.data.content !== before.get(key).content;
    if (!scanned(node) || edited) { nodes.push(node); continue; }
    // 重新归类后名称可能改变，按包含的文件找到对应的新模块，保留用户的选择和关系。
    const overlap = (item) => item.document.references.filter((path) => node.data.document.references.includes(path)).length;
    const item = after.get(key) ?? next.filter((entry) => overlap(entry)).sort((a, b) => overlap(b) - overlap(a))[0];
    if (!item) { nodes.push(node); continue; }
    if (item.key !== key) { const relation = relations[key]; delete relations[key]; if (relation && !Object.hasOwn(relations, item.key)) relations[item.key] = relation; }
    if (nodes.some((entry) => nodeKey(entry) === item.key)) continue;
    nodes.push({ ...node, data: documentNode(item, node.position).data });
  }
  const kept = new Set(nodes.map((node) => node.id));
  return { ...workspace, nodes, edges: workspace.edges.filter((edge) => kept.has(edge.source) && kept.has(edge.target)), ...(workspace.brief ? { brief: { ...brief, relations } } : {}) };
}
