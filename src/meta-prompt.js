import { orderedNodes, resolveValues } from './model.js';
import { briefDocument } from './project-scan.js';

export const promptStyles = {
  plan: { label: '先规划后实现', description: '先读代码、给出方案，确认后再动手', steps: ['阅读下方相关模块的当前代码，核对接口与依赖，指出文档与代码不一致的地方。', '给出实施方案：文件清单、公开接口、数据流和主要取舍。先不要修改代码，等我确认方案。', '确认后按方案分步实现，每一步保持项目可以构建。', '运行相关检查，汇报结果和未完成事项。'] },
  spec: { label: '规格驱动', description: '先写清接口与验收条件，再按规格实现', steps: ['阅读相关模块的当前代码，确认可以复用的接口。', '编写简短规格：公开接口与类型、输入输出、错误情况、边界，以及逐条可检查的验收条件。', '严格按规格实现；需要偏离规格时先说明原因并更新规格。', '逐条对照验收条件，给出对应的验证结果。'] },
  tdd: { label: '测试先行', description: '先写失败的测试，再完成最小实现', steps: ['阅读相关模块及其现有测试，沿用项目的测试框架和写法。', '先为目标行为、边界和错误情况编写测试，运行并确认测试因功能缺失而失败。', '编写使测试通过的最小实现，不为通过测试而写死结果或削弱断言。', '在测试通过的前提下整理代码，再运行完整的相关测试。'] },
  lean: { label: '小步精简', description: '最小改动，直接完成可用版本', steps: ['快速阅读直接相关的代码，优先复用现有能力。', '用最少的文件和抽象完成可用版本，不增加需求之外的功能与依赖。', '运行相关检查，用几句话说明改了什么、如何验证。'] },
  explore: { label: '方案探索', description: '比较多个方向，暂不写代码', steps: ['阅读相关模块的当前代码，理解现有约束。', '提出 3 个思路明显不同的方案，分别说明结构、接口示例、优点、代价和适用条件。', '推荐其中一个并说明理由，列出需要我决定的问题。', '本次只讨论方案，不修改任何文件。'] },
};
export const agents = {
  claude: { label: 'Claude Code', guide: '开始前阅读项目中的 CLAUDE.md（如果存在），遵守其中的约定。' },
  codex: { label: 'Codex', guide: '开始前阅读项目中的 AGENTS.md（如果存在），遵守其中的约定。' },
  generic: { label: '其他编程助手', guide: '开始前阅读项目中的协作约定文件（如 AGENTS.md、CLAUDE.md、CONTRIBUTING.md）。' },
};
export const relations = { reference: '参考', upstream: '上游 · 提供输入', downstream: '下游 · 使用结果', modify: '需要修改' };
export const emptyBrief = { name: '', goal: '', inputs: '', outputs: '', constraints: '', style: 'plan', styleNotes: '', agent: 'claude', relations: {}, includeOthers: false };

export const briefOf = (workspace) => ({ ...emptyBrief, ...workspace.brief });
export const nodeKey = (node) => node.data.templateKey ?? node.id;

export function buildMetaPrompt(workspace) {
  const brief = briefOf(workspace);
  if (!brief.goal.trim()) throw new Error('请先描述新模块要完成的目标。');
  const nodes = orderedNodes(workspace.nodes, workspace.edges).filter((node) => node.data.content.trim());
  const values = resolveValues(workspace);
  const fill = (text) => text.replace(/\{\{\s*([\w]+)\s*\}\}/g, (_, key) => values[key]?.trim() ? values[key] : `（待确认：${key}）`);
  const documents = nodes.filter((node) => node.data.document);
  const others = brief.includeOthers ? nodes.filter((node) => !node.data.document) : [];
  const relationOf = (node) => Object.hasOwn(brief.relations, nodeKey(node)) ? brief.relations[nodeKey(node)] : 'reference';
  const project = documents[0]?.data.document.project;
  const style = promptStyles[brief.style];
  const optional = [['输入', brief.inputs], ['输出', brief.outputs]];
  const missing = [!brief.name.trim() && !documents.some((node) => relationOf(node) === 'modify') && '代码放在哪里：新建模块，还是修改现有模块', !brief.inputs.trim() && '输入的来源与格式', !brief.outputs.trim() && '输出的格式与使用方', !documents.length && '项目中与本模块相关的代码'].filter(Boolean);
  const linked = Object.keys(relations).filter((key) => key !== 'reference').map((key) => [key, documents.filter((node) => relationOf(node) === key).map((node) => node.data.title)]).filter(([, titles]) => titles.length);
  const section = (title, body) => `## ${title}\n\n${body}`;
  return `${[
    `# 开发任务：${project ? `在 ${project} 中` : ''}${brief.style === 'explore' ? '设计' : '实现'}${brief.name.trim() ? `「${brief.name.trim()}」` : '以下目标'}`,
    section('目标', brief.goal.trim()),
    optional.some(([, text]) => text.trim()) && section('输入与输出', optional.filter(([, text]) => text.trim()).map(([label, text]) => `- ${label}：${text.trim()}`).join('\n')),
    linked.length && section('在项目中的位置', linked.map(([key, titles]) => `- ${relations[key]}：${titles.join('、')}`).join('\n')),
    section('工作方式', `${agents[brief.agent].guide}\n\n${style.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}${brief.styleNotes.trim() ? `\n\n风格要求：${brief.styleNotes.trim()}` : ''}`),
    section('约束', ['沿用项目现有的目录结构、命名和代码风格，优先复用已有模块。', '改动限于本任务范围；需要修改其他模块的公开接口时先说明影响。', '不虚构不存在的文件、接口或运行结果。', ...brief.constraints.split('\n').map((line) => line.trim().replace(/^[-*]\s+/, '')).filter(Boolean)].map((line) => `- ${line}`).join('\n')),
    missing.length && section('待确认信息', `以下内容尚未提供。先从代码中查找答案；仍会影响设计时再向我提问，不要自行假定。\n\n${missing.map((item) => `- ${item}`).join('\n')}`),
    documents.length && section('相关模块资料', `以下是本任务选定的模块，优先阅读它们；确有需要时再查看其他文件。具体实现以当前代码为准。\n\n${documents.map((node) => `### ${node.data.title}（${relations[relationOf(node)]}）\n\n${fill(relationOf(node) === 'reference' && !node.data.entries ? briefDocument(node.data.content) : node.data.content)}`).join('\n\n')}`),
    others.length && section('补充说明', others.map((node) => `### ${node.data.title}\n\n${fill(node.data.content)}`).join('\n\n')),
    section('完成标准', brief.style === 'explore' ? '- 每个方案都引用了项目中的真实文件。\n- 有明确推荐和待决定的问题。\n- 没有修改文件。' : `- 目标已经实现${linked.length ? '，并与「在项目中的位置」列出的模块正确配合' : ''}。\n- 正常流程、边界和错误情况有对应测试。\n- 项目已有的相关检查通过；未能运行的检查要如实说明。`),
  ].filter(Boolean).join('\n\n')}\n`;
}
