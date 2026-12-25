import { z } from 'zod';
import { projectDocuments, adviceTemplates } from './project-documents.js';
import { contentFromEntries } from './entries.js';

export const categories = {
  basic: { label: '基础模块', color: '#7362dc', caption: '定义角色、任务与输出方式' },
  knowledge: { label: '项目知识', color: '#3e9b81', caption: '让 Prompt 理解你的项目' },
  resource: { label: '外部资源', color: '#cb9446', caption: '引入文档、工具与参考资料' },
  suggestion: { label: '建议模块', color: '#be7d93', caption: '补充检查步骤与验收条件' },
};

export const templates = [
  { key: 'role', kind: 'basic', title: '角色设定', description: '赋予 AI 明确的身份与能力', content: '你是一位经验丰富的产品设计师，擅长需求分析、交互设计与清晰表达。请围绕 {{project_name}} 的目标提供有依据、可执行的建议。', usage: '放在流程开头。填写项目名称，并根据任务调整角色的专业领域。', variables: { project_name: '我的产品' }, source: '' },
  { key: 'task', kind: 'basic', title: '任务目标', description: '说明需要完成的具体工作', content: '请为 {{feature_name}} 编写完整的产品需求文档。说明用户需求、使用场景、操作流程与验收条件。', usage: '连接角色设定与项目知识。将功能名称替换为本次需要设计的功能。', variables: { feature_name: 'Prompt 可视化编辑器' }, source: '' },
  { key: 'format', kind: 'basic', title: '输出格式', description: '约定结果的结构与表达', content: '使用中文 Markdown 输出。依次包含：目标用户、需求说明、操作流程、边界情况、验收条件。保持表达清楚，信息不足时明确说明。', usage: '连接在流程末尾，统一最终回答的格式。', variables: {}, source: '' },
  { key: 'constraints', kind: 'basic', title: '行为约束', description: '设置任务的边界与规则', content: '依据提供的项目资料作答。明确区分已知信息与需要确认的信息。涉及代码时保留 identifier 的英文原名。', usage: '连接在任务目标之后，填写整个任务需要遵守的规则。', variables: {}, source: '' },
  { key: 'project', kind: 'knowledge', title: '项目背景', description: '产品定位、用户与业务目标', content: '{{project_name}} 是一个可视化 Prompt 设计工具。用户可以组合基础模块、项目知识与外部资源，生成适合自己项目的提示词。目标用户是产品经理、设计师与开发者。', usage: '填写真实的产品背景、目标用户和业务目标。project_name 与其他模块共享同一变量值。', variables: { project_name: '我的产品' }, source: '' },
  { key: 'guide', kind: 'knowledge', title: '项目使用指南', description: '说明项目内能力的使用方法', content: '项目能力：{{capability}}\n适用场景：{{scenario}}\n使用步骤：阅读项目说明，确认输入要求，执行操作并检查输出。\n验收要求：记录执行结果与尚未满足的条件。', usage: '像编写 skill 使用说明一样，填写能力名称、适用场景、操作步骤和验收要求。', variables: { capability: '需求文档生成', scenario: '新功能设计' }, source: '' },
  { key: 'docs', kind: 'resource', title: '参考文档', description: '附上链接与关键参考内容', content: '参考以下资料：\n{{reference_notes}}\n引用结论时注明资料来源。', usage: '填写资源地址，并将需要引用的正文粘贴到变量中。导出内容包含地址和已填写的正文；编辑器不会自动读取网页。', variables: { reference_notes: '交互设计需要覆盖空状态、加载状态、成功状态与异常状态。' }, source: '' },
  { key: 'tool', kind: 'resource', title: '工具使用说明', description: '说明外部工具的输入与操作', content: '工具名称：{{tool_name}}\n使用前确认工具可用及授权范围。根据工具文档准备输入参数，执行后检查返回结果。', usage: '填写工具名称，并在提示词正文中补充具体参数、操作步骤与结果检查方式。', variables: { tool_name: '项目文档检索工具' }, source: '' },
  ...projectDocuments,
  ...adviceTemplates,
];

const nodeSchema = z.object({
  id: z.string().min(1), type: z.literal('prompt'),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
  data: z.object({ kind: z.enum(['basic', 'knowledge', 'resource', 'suggestion']), title: z.string(), description: z.string(), content: z.string(), usage: z.string(), source: z.string(), variables: z.record(z.string(), z.string()), templateKey: z.string().optional(), document: z.object({ project: z.string(), references: z.array(z.string()), section: z.string() }).optional(), entries: z.array(z.object({ id: z.string().min(1), title: z.string(), content: z.string(), enabled: z.boolean(), templateKey: z.string().optional() })).optional() }).superRefine((data, context) => {
    if (!data.entries) return;
    if (new Set(data.entries.map((entry) => entry.id)).size !== data.entries.length) context.addIssue({ code: 'custom', message: '词条 ID 重复' });
    if (contentFromEntries(data.entries) !== data.content) context.addIssue({ code: 'custom', message: '词条内容与模块正文不一致' });
  }),
});
export const MAX_NODES = 200;
export const MAX_EDGES = 1000;
const briefSchema = z.object({ name: z.string(), goal: z.string(), inputs: z.string(), outputs: z.string(), constraints: z.string(), style: z.enum(['plan', 'spec', 'tdd', 'lean', 'explore']), styleNotes: z.string(), agent: z.enum(['claude', 'codex', 'generic']), relations: z.record(z.string(), z.enum(['reference', 'upstream', 'downstream', 'modify'])), includeOthers: z.boolean() });
export const workspaceSchema = z.object({ version: z.literal(1), name: z.string(), nodes: z.array(nodeSchema).max(MAX_NODES), edges: z.array(z.object({ id: z.string(), source: z.string(), target: z.string() })).max(MAX_EDGES), values: z.record(z.string(), z.string()), intent: z.string().optional(), brief: briefSchema.optional() });

export function makeNode(key, position, id = crypto.randomUUID()) {
  const { key: templateKey, ...data } = templates.find((template) => template.key === key);
  return { id, type: 'prompt', position, data: { ...structuredClone(data), templateKey } };
}

export function initialWorkspace() {
  const nodes = [makeNode('role', { x: 40, y: 90 }, 'role'), makeNode('project', { x: 295, y: 40 }, 'project'), makeNode('task', { x: 295, y: 205 }, 'task'), makeNode('format', { x: 550, y: 110 }, 'format')];
  return { version: 1, name: '产品需求设计助手', nodes, edges: [{ id: 'role-project', source: 'role', target: 'project' }, { id: 'project-task', source: 'project', target: 'task' }, { id: 'task-format', source: 'task', target: 'format' }], values: { project_name: 'Prompt Studio', feature_name: 'Prompt 可视化编辑器' } };
}

export function orderedNodes(nodes, edges) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (byId.size !== nodes.length) throw new Error('模块 ID 重复，请检查导入文件。');
  if (new Set(edges.map((edge) => edge.id)).size !== edges.length) throw new Error('连接 ID 重复，请检查导入文件。');
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) throw new Error('连接引用了不存在的模块。');
    incoming.set(edge.target, incoming.get(edge.target) + 1);
    outgoing.get(edge.source).push(edge.target);
  }
  const queue = nodes.filter((node) => incoming.get(node.id) === 0);
  const result = [];
  while (queue.length) {
    const node = queue.shift();
    result.push(node);
    for (const target of outgoing.get(node.id)) {
      incoming.set(target, incoming.get(target) - 1);
      if (incoming.get(target) === 0) queue.push(byId.get(target));
    }
  }
  if (result.length !== nodes.length) throw new Error('连接形成循环，请删除循环中的连接。');
  return result;
}

export function variableNames(nodes) {
  return [...new Set(nodes.flatMap((node) => [...node.data.content.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map((match) => match[1])))];
}

export function defaultValue(nodes, key) {
  return nodes.find((node) => Object.hasOwn(node.data.variables, key))?.data.variables[key] ?? '';
}

// 所有界面与导出共用的变量取值：工作流数值优先，其次为连接顺序中第一个模块默认值。
export function resolveValues(workspace, names = variableNames(workspace.nodes)) {
  const nodes = orderedNodes(workspace.nodes, workspace.edges);
  return Object.fromEntries(names.map((key) => [key, Object.hasOwn(workspace.values, key) ? workspace.values[key] : defaultValue(nodes, key)]));
}

// 仅阻止继续增加；已有内容的编辑与删除不受影响。
export function capacityError(current, next) {
  if (next.nodes.length > MAX_NODES && next.nodes.length > current.nodes.length) return `每个工作流最多包含 ${MAX_NODES} 个模块，请先删除不需要的模块。`;
  if (next.edges.length > MAX_EDGES && next.edges.length > current.edges.length) return `每个工作流最多包含 ${MAX_EDGES} 条连接，请先删除不需要的连接。`;
  return '';
}

export function compile(workspace, format = 'markdown') {
  if (!workspace.name.trim()) throw new Error('请填写工作流名称。');
  const nodes = orderedNodes(workspace.nodes, workspace.edges);
  const values = resolveValues(workspace, variableNames(nodes));
  const missing = Object.keys(values).filter((key) => !values[key].trim());
  if (missing.length) throw new Error(`请填写变量：${missing.join('、')}`);
  if (!nodes.length) throw new Error('请添加至少一个模块。');
  const blocks = nodes.map(({ id, data }) => {
    if (!data.title.trim() || !data.content.trim()) throw new Error('请填写每个模块的名称和提示词正文。');
    if (data.source && !z.url({ protocol: /^https?$/ }).safeParse(data.source).success) throw new Error(`「${data.title}」的资源地址需要使用有效的 HTTP 或 HTTPS 链接。`);
    return { id, kind: data.kind, title: data.title, usage: data.usage, source: data.source, ...(data.document ? { document: data.document } : {}), content: data.content.replace(/\{\{\s*([\w]+)\s*\}\}/g, (_, key) => values[key]) };
  });
  if (format === 'json') return JSON.stringify({ version: 1, name: workspace.name, variables: values, blocks }, null, 2);
  return `# ${workspace.name}\n\n${blocks.map((block, index) => `## ${index + 1}. ${block.title}\n\n${block.usage ? `使用说明：${block.usage}\n\n` : ''}${block.document ? `项目文档：${block.document.project} / ${block.document.section}\n参考文件：${block.document.references.join('、')}\n\n` : ''}${block.source ? `资源地址：${block.source}\n\n` : ''}${block.content}`).join('\n\n---\n\n')}\n`;
}

export function parseWorkspace(text) {
  const workspace = workspaceSchema.parse(JSON.parse(text));
  orderedNodes(workspace.nodes, workspace.edges);
  return workspace;
}

export function arrangeNodes(nodes, edges) {
  const levels = new Map();
  const rows = new Map();
  return orderedNodes(nodes, edges).map((node) => {
    const parents = edges.filter((edge) => edge.target === node.id);
    const level = parents.length ? Math.max(...parents.map((edge) => levels.get(edge.source))) + 1 : 0;
    const row = rows.get(level) ?? 0;
    levels.set(node.id, level);
    rows.set(level, row + 1);
    return { ...node, position: { x: 40 + level * 260, y: 70 + row * 155 } };
  });
}

export function workspaceIssues(workspace) {
  const issues = [];
  if (!workspace.name.trim()) issues.push({ field: 'name', message: '请填写工作流名称' });
  if (!workspace.nodes.length) issues.push({ field: 'nodes', message: '请添加至少一个模块' });
  for (const node of workspace.nodes) {
    if (!node.data.title.trim()) issues.push({ nodeId: node.id, field: 'title', message: '请填写模块名称' });
    if (!node.data.content.trim()) issues.push({ nodeId: node.id, field: 'content', message: `「${node.data.title || '未命名模块'}」需要填写提示词正文` });
    if (node.data.source && !z.url({ protocol: /^https?$/ }).safeParse(node.data.source).success) issues.push({ nodeId: node.id, field: 'source', message: `「${node.data.title || '未命名模块'}」的资源地址无效` });
  }
  for (const [key, value] of Object.entries(resolveValues(workspace))) {
    if (!value.trim()) issues.push({ field: 'variable', key, message: `请填写变量 ${key}` });
  }
  return issues;
}
