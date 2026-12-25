import { moduleKey, overviewKey } from './project-scan.js';

export const NODE_WIDTH = 232;
export const NODE_HEIGHT = 104;
export const COLUMN = 272;
const ROW = 158;


// 从没有调用方的入口开始计算最长依赖路径；遇到循环依赖时忽略回到路径上的那条边。
function depths(modules) {
  const byPath = new Map(modules.map((module) => [module.path, module]));
  const targets = (path) => byPath.get(path).dependsOn.filter((target) => byPath.has(target));
  const state = new Map();
  const order = [];
  const forward = new Map(modules.map((module) => [module.path, []]));
  const visit = (path) => {
    state.set(path, 'open');
    for (const target of targets(path)) {
      if (state.get(target) === 'open') continue;
      forward.get(path).push(target);
      if (!state.has(target)) visit(target);
    }
    state.set(path, 'done');
    order.unshift(path);
  };
  for (const module of [...modules].sort((a, b) => a.usedBy.length - b.usedBy.length || (a.path < b.path ? -1 : 1))) if (!state.has(module.path)) visit(module.path);
  const depth = new Map(modules.map((module) => [module.path, 0]));
  for (const path of order) for (const target of forward.get(path)) depth.set(target, Math.max(depth.get(target), depth.get(path) + 1));
  return depth;
}

export function buildGraph(analysis, columns = analysis.modules.length <= 6 ? 2 : 3) {
  const known = new Set(analysis.modules.map((module) => module.path));
  const edges = analysis.modules.flatMap((module) => module.dependsOn.filter((target) => known.has(target)).map((target) => ({ id: `${module.path}->${target}`, source: moduleKey(module.path), target: moduleKey(target) })));
  const linked = analysis.modules.filter((module) => module.dependsOn.some((path) => known.has(path)) || module.usedBy.some((path) => known.has(path)));
  const alone = analysis.modules.filter((module) => !linked.includes(module));
  const depth = depths(linked);

  // 按依赖深度从上到下排列，每行数量固定，使图谱接近面板比例、文字保持可读。
  // 行内按上方调用方的平均位置排序，减少连线交叉；隔行错开，避免连线穿过节点中心。
  const position = new Map();
  const average = (module) => {
    const above = module.usedBy.filter((path) => position.has(path)).map((path) => position.get(path).x);
    return above.length ? above.reduce((sum, x) => sum + x, 0) / above.length : 0;
  };
  const sorted = [...linked].sort((a, b) => depth.get(a.path) - depth.get(b.path) || b.usedBy.length - a.usedBy.length || (a.path < b.path ? -1 : 1));
  let row = 1;
  for (const items of [sorted, alone]) for (let index = 0; index < items.length; index += columns) {
    const line = items.slice(index, index + columns).sort((a, b) => average(a) - average(b) || (a.path < b.path ? -1 : 1));
    const shift = line.length === columns ? (row % 2 ? -1 : 1) * COLUMN / 8 : 0;
    line.forEach((module, column) => position.set(module.path, { x: (column - (line.length - 1) / 2) * COLUMN + shift, y: row * ROW }));
    row += 1;
  }

  const nodes = analysis.modules.map((module, index) => ({ key: moduleKey(module.path), path: module.path, group: index, label: module.path, summary: module.summary, count: module.files.length, position: position.get(module.path) }));
  return { nodes: [{ key: overviewKey, path: '', group: -1, label: '项目概览', summary: '', count: 0, position: { x: (NODE_WIDTH - 176) / 2, y: 54 } }, ...nodes], edges };
}

export function neighbours(edges, key) {
  return { uses: new Set(edges.filter((edge) => edge.source === key).map((edge) => edge.target)), usedBy: new Set(edges.filter((edge) => edge.target === key).map((edge) => edge.source)) };
}
