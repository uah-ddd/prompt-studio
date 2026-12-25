// 将文件归并为功能模块。界面、推荐和提示词都以功能模块为单位，文件只作为其内容出现。
const stem = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
const folder = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const unique = (items) => [...new Set(items)];
const GENERIC = new Set(['index', 'main', 'use', 'the', 'js', 'src', 'lib', 'base', 'utils', 'util', 'init']);
const words = (path) => stem(path).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !GENERIC.has(word));

export const targetCount = (count) => count <= 6 ? count : Math.min(9, Math.max(4, Math.round(Math.sqrt(count) * 1.3)));

// 依据目录、命名和依赖的平均关联度逐步合并；被普遍使用的文件关联度较低，避免把所有内容吸到一起。
export function groupLocally(modules) {
  const target = targetCount(modules.length);
  const limit = Math.ceil(modules.length / target * 1.8);
  const score = (a, b) => {
    const shared = words(a.path).filter((word) => words(b.path).includes(word)).length;
    const link = (from, to) => from.dependsOn.includes(to.path) ? 1.6 / Math.sqrt(Math.max(1, to.usedBy.length)) : 0;
    return (folder(a.path) === folder(b.path) ? 0.6 : 0) + Math.min(shared, 2) * 0.9 + link(a, b) + link(b, a);
  };
  const affinity = new Map(modules.map((a) => [a.path, new Map(modules.map((b) => [b.path, a === b ? 0 : score(a, b)]))]));
  let clusters = modules.map((module) => [module]);
  while (clusters.length > target) {
    let best = null;
    for (let i = 0; i < clusters.length; i += 1) for (let j = i + 1; j < clusters.length; j += 1) {
      const size = clusters[i].length + clusters[j].length;
      if (size > limit) continue;
      let sum = 0;
      for (const a of clusters[i]) for (const b of clusters[j]) sum += affinity.get(a.path).get(b.path);
      const value = sum / (clusters[i].length * clusters[j].length) - size * 0.02;
      if (!best || value > best.value) best = { i, j, value };
    }
    if (!best) break;
    clusters = [...clusters.filter((_, index) => index !== best.i && index !== best.j), [...clusters[best.i], ...clusters[best.j]]];
  }
  return clusters.map((cluster) => {
    const lead = [...cluster].sort((a, b) => b.usedBy.length + b.dependsOn.length - a.usedBy.length - a.dependsOn.length || (a.path < b.path ? -1 : 1))[0];
    const folders = unique(cluster.map((module) => folder(module.path)));
    const wholeFolder = folders.length === 1 && folders[0] && cluster.length > 1 && modules.filter((module) => folder(module.path) === folders[0]).length === cluster.length;
    return { name: wholeFolder ? folders[0] : cluster.length > 1 ? stem(lead.path) : lead.path, description: cluster.length > 1 ? '' : lead.summary, paths: cluster.map((module) => module.path) };
  });
}

// 返回与文件级模块结构相同的功能模块；path 是名称，members 是其中的文件级模块。
export function unitsOf(analysis) {
  const byPath = new Map(analysis.modules.map((module) => [module.path, module]));
  const insights = analysis.insights;
  const described = (module) => insights && Object.hasOwn(insights.modules, module.path) ? insights.modules[module.path] : module.summary;
  let groups = groupLocally(analysis.modules);
  if (insights?.groups.length) {
    groups = insights.groups.map((group) => ({ ...group, paths: group.paths.filter((path) => byPath.has(path)) })).filter((group) => group.paths.length);
    const placed = new Set(groups.flatMap((group) => group.paths));
    const rest = analysis.modules.filter((module) => !placed.has(module.path)).map((module) => module.path);
    if (rest.length) groups.push({ name: '未归类', description: '重新归类后会并入对应的功能模块。', paths: rest });
  }
  const names = new Map();
  const owner = new Map();
  const named = groups.map((group) => {
    const count = (names.get(group.name) ?? 0) + 1;
    names.set(group.name, count);
    const name = count > 1 ? `${group.name} ${count}` : group.name;
    group.paths.forEach((path) => owner.set(path, name));
    return { ...group, name };
  });
  const units = named.map((group) => {
    const members = group.paths.map((path) => ({ ...byPath.get(path), summary: described(byPath.get(path)) }));
    return {
      path: group.name, summary: group.description, members, files: members.flatMap((module) => module.files),
      symbols: unique(members.flatMap((module) => module.symbols.slice(0, Math.max(2, Math.ceil(12 / members.length))))),
      external: unique(members.flatMap((module) => module.external)), tests: unique(members.flatMap((module) => module.tests)),
      dependsOn: unique(members.flatMap((module) => module.dependsOn.map((path) => owner.get(path)))).filter((name) => name && name !== group.name),
      extension: members.find((module) => module.extension)?.extension,
    };
  });
  for (const unit of units) unit.usedBy = units.filter((item) => item.dependsOn.includes(unit.path)).map((item) => item.path);
  return units;
}

export const viewOf = (analysis) => ({ ...analysis, modules: unitsOf(analysis) });
