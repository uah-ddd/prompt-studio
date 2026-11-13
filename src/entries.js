export const entryTemplates = [
  { key: 'role', title: '角色与能力', content: '请以熟悉当前领域的专业人员身份完成任务，说明判断依据。', reason: '明确处理任务时需要的专业能力。', kinds: ['basic'] },
  { key: 'goal', title: '任务目标', content: '请围绕本次任务给出具体结果，并说明完成条件。', reason: '为当前 Prompt 补充明确的完成目标。', kinds: ['basic', 'knowledge'] },
  { key: 'context', title: '输入与背景', content: '请结合已提供的项目背景和输入资料。信息不足时列出需要确认的内容。', reason: '说明输入范围和信息不足时的处理方法。', kinds: ['knowledge', 'basic'] },
  { key: 'source', title: '资料使用规则', content: '引用资料中的结论时注明来源，说明它与本次任务的关系。', reason: '当前模块涉及资料，补充引用方法。', kinds: ['resource', 'knowledge'] },
  { key: 'boundary', title: '边界与异常', content: '覆盖输入不完整、操作失败和异常状态，并说明对应处理方式。', reason: '补充任务执行中的异常情况。', kinds: ['basic', 'suggestion'] },
  { key: 'verification', title: '验收方法', content: '列出可执行的检查步骤与预期结果，完成后记录实际验证结果。', reason: '让完成结果具有可检查的依据。', kinds: ['suggestion', 'knowledge', 'basic'] },
  { key: 'format', title: '输出要求', content: '使用中文 Markdown，按清晰的标题组织结果，保留必要的代码和操作步骤。', reason: '为当前模块明确回答的组织方式。', kinds: ['basic', 'suggestion', 'resource'] },
];

export function entriesFor(node) {
  return node.data.entries ?? [{ id: `${node.id}:body`, title: '提示词正文', content: node.data.content, enabled: true }];
}

export function contentFromEntries(entries) {
  return entries.filter((entry) => entry.enabled).map((entry) => entry.content).filter((content) => content.trim()).join('\n\n');
}

export function withEntries(data, entries) {
  return { ...data, entries, content: contentFromEntries(entries) };
}

export function entrySuggestions(node) {
  const entries = entriesFor(node);
  const text = node.data.content;
  const covered = {
    role: /你是|身份|角色|专业人员/.test(text), goal: /任务|目标|完成条件/.test(text),
    context: /背景|输入|资料/.test(text), source: /来源|引用/.test(text),
    boundary: /异常|失败|不完整/.test(text), verification: /验证|验收|检查步骤/.test(text),
    format: /Markdown|输出格式|组织结果/.test(text),
  };
  return entryTemplates.filter((item) => item.kinds.includes(node.data.kind) && !entries.some((entry) => entry.templateKey === item.key || entry.title === item.title || entry.content === item.content) && !covered[item.key]);
}
