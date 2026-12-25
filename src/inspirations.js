import { moduleKey, overviewKey } from './project-scan.js';

const short = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '') || path;
const REMOTE = /^(axios|got|ky|node-fetch|undici|requests|httpx|aiohttp|net\/http|openai|@anthropic-ai\/sdk|anthropic|stripe|ioredis|redis|pg|mysql2|mongodb|mongoose|@prisma\/client|sqlalchemy|database\/sql)$/;
const COMMON = new Set(['index', 'main', 'base', 'test', 'tests', 'readme', 'http', 'https', 'json', 'code', 'file', 'files', 'python', 'this', 'that', 'with', 'from', 'module', 'modules', 'project']);

// 用文字中的英文标识匹配模块路径、文件名和接口名。中文描述没有对应标识时不猜测。
export function relatedModules(text, modules, limit = 4) {
  const words = new Set((text.match(/[A-Za-z][A-Za-z0-9_]{2,}/g) ?? []).map((word) => word.toLowerCase()).filter((word) => !COMMON.has(word)));
  const score = (module) => {
    const names = new Set([module.path, ...module.files].flatMap((path) => path.toLowerCase().replace(/\.[^./]+$/, '').split(/[/_.-]/)));
    const symbols = new Set(module.symbols.map((symbol) => symbol.match(/^\w+/)?.[0].toLowerCase()));
    return [...words].reduce((sum, word) => sum + (names.has(word) ? 2 : 0) + (symbols.has(word) ? 2 : 0), 0);
  };
  return modules.map((module) => [module, score(module)]).filter(([, value]) => value).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([module]) => module);
}

// 有 Claude Code 分析结果时优先使用，否则使用本地规则。
// 本地灵感只来自可核对的依据：项目自己记录的缺口、已有扩展点、外部访问和用户选中的模块。
// 依赖数量本身不能说明需要新模块，因此不据此提出建议。
export function getInspirations(analysis, chosenKeys = []) {
  const { modules, gaps, insights } = analysis;
  const ideas = [];
  const add = (id, title, reason, name, goal, relations) => ideas.push({ id, title, reason, patch: { name, goal }, relations });
  const chosen = modules.filter((module) => chosenKeys.includes(moduleKey(module.path)));
  if (chosen.length === 2 && !chosen[0].dependsOn.includes(chosen[1].path) && !chosen[1].dependsOn.includes(chosen[0].path)) {
    const [first, second] = chosen;
    add(`bridge:${first.path}:${second.path}`, `连接 ${short(first.path)} 与 ${short(second.path)}`, '你选中了这两个模块，它们之间没有直接依赖。请先确认业务上确实需要连接。', `${short(first.path)}-${short(second.path)}-bridge`, `在 ${first.path} 与 ${second.path} 之间建立中间模块，接收前者的结果，完成转换与校验后交给后者，两侧模块不直接相互依赖。`, { [moduleKey(first.path)]: 'upstream', [moduleKey(second.path)]: 'downstream' });
  }
  if (insights?.ideas.length) {
    for (const [index, { title, reason, relations, evidence, name, goal, inputs, outputs }] of insights.ideas.entries()) ideas.push({ id: `claude:${index}`, title, reason, evidence, patch: { name, goal, inputs, outputs }, relations: { [overviewKey]: 'reference', ...Object.fromEntries(Object.entries(relations).map(([path, relation]) => [moduleKey(path), relation])) } });
    return ideas;
  }
  for (const gap of gaps) add(`gap:${gap.text}`, gap.text, `项目在 ${gap.file} 的「${gap.section}」中记录了这一点。`, '', `解决项目记录的问题：${gap.text}`, { [overviewKey]: 'reference', ...Object.fromEntries(relatedModules(gap.text, modules, 2).map((module) => [moduleKey(module.path), 'reference'])) });
  for (const module of chosen.length ? chosen : modules) {
    if (module.extension) add(`extend:${module.path}`, `为 ${short(module.path)} 增加一种实现`, `${module.extension.implementations.map(short).join('、')} 都基于 ${short(module.extension.base)}，这里已有扩展方式。`, `${module.path}/…`, `在 ${module.path} 中参照 ${module.extension.implementations.join('、')}，按 ${module.extension.base} 的约定增加一种新实现：（填写你需要的能力）。`, { [overviewKey]: 'reference', [moduleKey(module.path)]: 'modify' });
    const remote = module.external.find((name) => REMOTE.test(name));
    if (remote) add(`gateway:${module.path}`, `检查 ${short(module.path)} 的外部访问`, `它使用 ${remote} 访问外部服务或数据。`, `${short(module.path)}-gateway`, `检查 ${module.path} 通过 ${remote} 进行的访问，将超时、错误转换和日志集中到访问网关，并允许测试时替换实现。已有相应处理时说明现状，不重复建设。`, { [moduleKey(module.path)]: 'modify' });
  }
  return ideas.slice(0, 8);
}
