import { templates, makeNode, orderedNodes } from './model.js';

export function matchesTemplate(node, key) {
  const template = templates.find((item) => item.key === key);
  return node.data.templateKey === key || (!node.data.templateKey && node.data.title === template?.title);
}

export function getRecommendations(workspace) {
  const present = (key) => workspace.nodes.some((node) => matchesTemplate(node, key));
  const contextText = [workspace.intent ?? '', workspace.name, ...workspace.nodes.filter((node) => !node.data.document && node.data.kind !== 'suggestion').map((node) => `${node.data.title} ${node.data.content}`), ...Object.values(workspace.values)].join(' ').toLowerCase();
  const taskText = workspace.intent?.trim().toLowerCase() || contextText;
  const studio = contextText.includes('prompt studio') || workspace.nodes.some((node) => node.data.document?.project === 'Prompt Studio');
  const candidates = [];
  const recommend = (key, reason) => {
    if (!present(key)) candidates.push({ key, reason, template: templates.find((template) => template.key === key) });
  };
  if (!workspace.nodes.some((node) => node.data.content.trim())) {
    recommend('role', '当前流程还没有提示词内容，可以从明确角色开始。');
    recommend('task', '补充要完成的任务，让后续模块围绕同一个目标组织。');
    return candidates;
  }
  if (!present('task')) recommend('task', '流程尚未包含任务目标模板，可补充具体输入与预期结果。');
  if (studio) {
    recommend('studio-overview', '当前流程涉及 Prompt Studio，可引用编辑器自身的产品说明。');
    if (/代码|开发|实现|重构|调试|react|组件|code|debug/.test(taskText)) recommend('studio-architecture', '任务涉及开发或代码修改，代码结构块提供相关文件的职责和入口。');
    if (/流程|变量|导出|导入|保存|数据|export|import/.test(taskText)) recommend('studio-data', '任务涉及流程或数据操作，补充连接排序、变量和导出规则。');
    if (/交互|页面|界面|手机|移动端|拖拽|画布|ui|ux/.test(taskText)) recommend('studio-interaction', '任务涉及页面交互，补充画布、配置面板、键盘和手机操作规则。');
    if (/测试|验证|验收|修复|开发|实现|test/.test(taskText)) recommend('studio-validation', '任务涉及实现或验证，提供项目中可以运行的命令和验收范围。');
  }
  if (/设计|交互|开发|实现|功能|需求|修复|design|feature/.test(taskText)) recommend('advice-acceptance', '任务涉及功能或设计，建议补充可检查的完成条件。');
  if (workspace.nodes.length >= 3) recommend('advice-review', '流程已组合多个模块，可以加入方案检查，补充遗漏条件和待确认信息。');
  if (!present('format')) recommend('format', '流程尚未包含输出格式模板，可以明确最终回答的结构。');
  return candidates;
}

export function recommendationPlacement(workspace, key) {
  if (key === 'role') return '放在流程开头';
  if (key === 'format') return '连接到全部末尾模块之后';
  const output = workspace.nodes.find((node) => matchesTemplate(node, 'format'));
  return output ? `插入「${output.data.title || '输出格式'}」之前` : workspace.nodes.length ? '连接到全部末尾模块之后' : '添加为第一个模块';
}

export function acceptRecommendation(workspace, key, id = crypto.randomUUID()) {
  if (!getRecommendations(workspace).some((item) => item.key === key)) throw new Error('这条建议已不适用于当前流程。');
  const output = key !== 'format' && key !== 'role' ? workspace.nodes.find((node) => matchesTemplate(node, 'format')) : undefined;
  const node = makeNode(key, output ? { x: output.position.x, y: output.position.y + 155 } : { x: 40, y: 70 });
  node.id = id;
  node.selected = true;
  let edges = [...workspace.edges];
  if (key === 'role') {
    const roots = workspace.nodes.filter((item) => !edges.some((edge) => edge.target === item.id));
    edges.push(...roots.map((item) => ({ id: crypto.randomUUID(), source: node.id, target: item.id })));
  } else if (output) {
    edges = edges.map((edge) => edge.target === output.id ? { ...edge, target: node.id } : edge);
    edges.push({ id: crypto.randomUUID(), source: node.id, target: output.id });
  } else {
    const terminals = workspace.nodes.filter((item) => !edges.some((edge) => edge.source === item.id));
    edges.push(...terminals.map((item) => ({ id: crypto.randomUUID(), source: item.id, target: node.id })));
    node.position = { x: terminals.length ? Math.max(...terminals.map((item) => item.position.x)) + 260 : 40, y: 70 };
  }
  while (workspace.nodes.some((item) => Math.abs(item.position.x - node.position.x) < 210 && Math.abs(item.position.y - node.position.y) < 135)) node.position.y += 155;
  const nodes = [...workspace.nodes.map((item) => ({ ...item, selected: false })), node];
  orderedNodes(nodes, edges);
  return { ...workspace, nodes, edges };
}
