import { z } from 'zod';
import { claudeInsights } from './claude-analysis.js';

// 项目分析：输入文件清单，输出模块清单与可加入流程的文档。纯函数，不访问浏览器或网络。
export const IGNORED_DIRS = new Set(['node_modules', 'bower_components', 'vendor', 'dist', 'build', 'out', 'target', 'coverage', '__pycache__', 'venv', 'env', 'site-packages', 'obj', 'Pods', 'DerivedData']);
export const MAX_FILES = 5000;
export const MAX_TEXT_BYTES = 200_000;
export const MAX_MODULES = 60;

const CODE = /\.(jsx?|mjs|cjs|tsx?|vue|svelte|py|go|java|kt|rs|cs|php|rb|swift)$/i;
const TEST = /(^|\/)(tests?|__tests__|spec|e2e)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.go$|Tests?\.(java|kt|cs)$/i;
const MANIFEST = /(^|\/)(package\.json|go\.mod|pyproject\.toml|requirements\.txt|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|README(\.zh-CN)?\.md|ROADMAP\.md|TODO\.md)$/i;
const PYTHON_STDLIB = new Set('__future__ abc argparse array ast asyncio base64 bisect codecs collections concurrent configparser contextlib copy csv ctypes dataclasses datetime decimal difflib email enum errno fcntl filecmp fnmatch fractions functools gc getpass glob graphlib gzip hashlib heapq hmac html http importlib inspect io ipaddress itertools json logging lzma math mimetypes msvcrt multiprocessing operator os pathlib pickle pkgutil platform pprint queue random re runpy sched secrets select shlex shutil signal site socket sqlite3 ssl stat statistics string struct subprocess sys tarfile tempfile textwrap threading time timeit tomllib traceback types typing unicodedata unittest urllib uuid warnings weakref webbrowser xml zipfile zlib zoneinfo'.split(' '));
const CONTAINERS = new Set(['src', 'lib', 'app', 'apps', 'packages', 'modules', 'features', 'services', 'components', 'pages', 'views', 'domains', 'domain', 'internal', 'pkg', 'cmd', 'server', 'client', 'backend', 'frontend', 'api', 'core', 'controllers', 'routes', 'hooks', 'stores', 'utils']);

export function ignoredDirectory(name) { return IGNORED_DIRS.has(name) || name.startsWith('.'); }
export function isCode(path) { return CODE.test(path) && !/\.(min\.js|d\.ts)$/i.test(path); }
export function needsText(path, size) { return size <= MAX_TEXT_BYTES && (isCode(path) || MANIFEST.test(path)); }

const base = (path) => path.slice(path.lastIndexOf('/') + 1);
const dir = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const stem = (path) => base(path).replace(/\.[^.]+$/, '');
const unique = (items) => [...new Set(items)];
// 扫描得到的文字不应被当作 Prompt 变量。
const plain = (text) => text.replaceAll('{{', '{ {').replaceAll('}}', '} }');
const clip = (text, size) => text.length > size ? `${text.slice(0, size)}…` : text;

function matches(text, ...patterns) {
  return unique(patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1])));
}

// 读取从 index 处括号开始的参数表，压缩为一行；过长或不完整时省略。
function parameters(text, index) {
  let depth = 0;
  for (let end = index; end < Math.min(text.length, index + 600); end += 1) {
    if ('([{'.includes(text[end])) depth += 1;
    else if (')]}'.includes(text[end]) && !--depth) {
      const value = text.slice(index, end + 1).replace(/\s*(#|\/\/)[^\n]*/g, '').replace(/\s+/g, ' ').replace(/\( /, '(').replace(/,? \)$/, ')');
      return { value: value.length > 110 ? '(…)' : value, end: end + 1 };
    }
  }
  return { value: '(…)', end: index };
}

// 类附带公开方法：只有类名不足以判断能否复用。
function pythonSymbols(text) {
  const symbols = [];
  let current = null;
  let offset = 0;
  for (const line of text.split('\n')) {
    const top = line.match(/^(?:async\s+)?(def|class)\s+([A-Za-z]\w*)/);
    if (top) {
      const open = text.indexOf('(', offset + top[0].length - 1);
      const call = top[1] === 'def' ? parameters(text, open) : null;
      const returns = call && text.slice(call.end, call.end + 60).match(/^\s*(->\s*[^:\n]+)/)?.[1].trim();
      current = { name: `${top[2]}${call?.value ?? ''}${returns ? ` ${returns}` : ''}`, methods: [], isClass: top[1] === 'class' };
      symbols.push(current);
    } else {
      if (/^[^\s#)]/.test(line)) current = null;
      const method = current?.isClass && line.match(/^(?: {4}|\t)(?:async\s+)?def\s+([A-Za-z]\w*)/);
      if (method && !current.methods.includes(method[1])) current.methods.push(method[1]);
    }
    offset += line.length + 1;
  }
  return symbols.map(({ name, methods }) => methods.length ? `${name}（${methods.slice(0, 8).join('、')}${methods.length > 8 ? '…' : ''}）` : name);
}

export function exportedSymbols(path, text) {
  if (/\.(jsx?|mjs|cjs|tsx?|vue|svelte)$/i.test(path)) {
    const named = [...text.matchAll(/^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm)].map((match) => {
      const rest = match.index + match[0].length;
      const lead = match[1].startsWith('function') ? text.slice(rest).match(/^\s*(?:<[^>(]*>)?\s*(?=\()/) : text.slice(rest, rest + 200).match(/^\s*=\s*(?:async\s*)?(?=\([^\n]*=>)/);
      return `${match[2]}${lead ? parameters(text, rest + lead[0].length).value : ''}`;
    });
    const lists = [...text.matchAll(/^\s*export\s+(?:type\s+)?\{([^}]*)\}/gm)].flatMap((match) => match[1].split(',').map((item) => item.trim().split(/\s+as\s+/).at(-1).replace(/^type\s+/, ''))).filter((name) => /^[\w$]+$/.test(name));
    return unique([...named, ...matches(text, /^\s*(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/gm), ...lists]);
  }
  if (/\.py$/i.test(path)) return pythonSymbols(text);
  if (/\.go$/i.test(path)) return unique([...[...text.matchAll(/^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)(?=\()/gm)].map((match) => `${match[1]}${parameters(text, match.index + match[0].length).value}`), ...matches(text, /^type\s+([A-Z]\w*)/gm)]);
  if (/\.rs$/i.test(path)) return matches(text, /^\s*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type)\s+(\w+)/gm);
  if (/\.kt$/i.test(path)) return matches(text, /^(?:(?:public|data|sealed|abstract|open)\s+)*(?:class|interface|object|fun)\s+(\w+)/gm);
  if (/\.(java|cs|php|swift)$/i.test(path)) return matches(text, /^\s*(?:public|open)\s+(?:(?:static|final|abstract|sealed|partial)\s+)*(?:class|interface|enum|record|struct|func)\s+(\w+)/gm);
  if (/\.rb$/i.test(path)) return matches(text, /^\s*(?:class|module)\s+(\w+)/gm);
  return [];
}

function normalize(path) {
  const parts = [];
  for (const part of path.split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop(); } else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function importResolver(files) {
  const paths = new Set(files.map((file) => file.path));
  const goModules = files.filter((file) => base(file.path) === 'go.mod').map((file) => ({ root: dir(file.path), name: file.text?.match(/^module\s+(\S+)/m)?.[1] })).filter((item) => item.name);
  const byPackagePath = new Map(files.filter((file) => /\.(java|kt)$/i.test(file.path)).map((file) => [file.path.replace(/^.*?(?:java|kotlin)\//, ''), file.path]));
  const pick = (stemPath, suffixes) => stemPath === null ? undefined : suffixes.map((suffix) => normalize(`${stemPath}${suffix}`)).find((path) => paths.has(path));
  const scriptSuffixes = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];
  return ({ path, text = '' }) => {
    const local = [];
    const external = [];
    if (/\.(jsx?|mjs|cjs|tsx?|vue|svelte)$/i.test(path)) {
      for (const name of matches(text, /\b(?:from|import)\s*['"]([^'"\n]+)['"]/g, /\b(?:require|import)\(\s*['"]([^'"\n]+)['"]\s*\)/g)) {
        const alias = name.match(/^[@~]\/(.*)/);
        const stems = name.startsWith('.') ? [normalize(`${dir(path)}/${name}`)] : alias ? [`${path.match(/^(.*?)src\//)?.[1] ?? ''}src/${alias[1]}`, alias[1]] : [];
        const candidates = stems.flatMap((item) => item === null ? [] : [item, item.replace(/\.jsx?$/, '')]);
        const target = candidates.map((item) => pick(item, scriptSuffixes)).find(Boolean);
        if (target) local.push(target); else if (!stems.length) external.push(name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0]);
      }
    } else if (/\.py$/i.test(path)) {
      const names = [...text.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\s+(\([^)]*\)|[^\n]*)/gm)].flatMap((match) => [match[1], ...match[2].replace(/[()]|#[^\n]*/g, '').split(',').map((item) => item.trim().split(/\s/)[0]).filter((item) => /^\w+$/.test(item)).map((item) => `${match[1]}${match[1].endsWith('.') ? '' : '.'}${item}`)]);
      for (const name of [...names, ...matches(text, /^\s*import\s+([\w.]+)/gm)]) {
        const dots = name.match(/^\.*/)[0].length;
        const tail = name.slice(dots).replaceAll('.', '/');
        const roots = dots ? [normalize(`${dir(path)}/${'../'.repeat(dots - 1)}`)] : ['', 'src', ...path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'))];
        const target = tail && roots.filter((root) => root !== null).map((root) => pick(`${root}/${tail}`, ['.py', '/__init__.py'])).find(Boolean);
        if (target) local.push(target); else if (!dots && !PYTHON_STDLIB.has(name.split('.')[0])) external.push(name.split('.')[0]);
      }
    } else if (/\.go$/i.test(path)) {
      const block = [...text.matchAll(/^import\s+(?:\(([\s\S]*?)\)|(?:\w+\s+)?("[^"]+"))/gm)].map((match) => match[1] ?? match[2]).join('\n');
      for (const name of matches(block, /"([^"]+)"/g)) {
        const owner = goModules.find((item) => name === item.name || name.startsWith(`${item.name}/`));
        const folder = owner && normalize(`${owner.root}/${name.slice(owner.name.length)}`);
        const target = owner && files.find((file) => /\.go$/i.test(file.path) && dir(file.path) === folder);
        if (target) local.push(target.path); else if (!owner) external.push(name);
      }
    } else if (/\.(java|kt)$/i.test(path)) {
      for (const name of matches(text, /^import\s+(?:static\s+)?([\w.]+)/gm)) {
        const target = byPackagePath.get(`${name.replaceAll('.', '/')}.java`) ?? byPackagePath.get(`${name.replaceAll('.', '/')}.kt`);
        if (target) local.push(target); else external.push(name.split('.').slice(0, 3).join('.'));
      }
    }
    return { local: unique(local).filter((item) => item !== path), external: unique(external) };
  };
}

// 容器目录（src、services 等）的子目录和文件各自成为模块；其他目录整体作为一个模块。
function groupModules(codeFiles) {
  const groups = new Map();
  const add = (path, file) => groups.set(path, [...(groups.get(path) ?? []), file]);
  // packageRoot：Java/Kotlin 源码根到第一个分叉的包，其子包各自成为模块。
  const visit = (folder, files, packageRoot = false) => {
    const prefix = folder ? `${folder}/` : '';
    const direct = files.filter((file) => dir(file.path) === folder);
    const children = new Map();
    for (const file of files) if (dir(file.path) !== folder) {
      const child = `${prefix}${file.path.slice(prefix.length).split('/')[0]}`;
      children.set(child, [...(children.get(child) ?? []), file]);
    }
    // 文件较多的目录通常是整个应用包，继续向下拆分；较小的目录视为内聚模块。
    const container = !folder || files.length > 8 || packageRoot || CONTAINERS.has(base(folder).toLowerCase());
    const passage = !direct.length && children.size === 1;
    if (!container && !passage) { files.forEach((file) => add(folder, file)); return; }
    // Go 以目录为包；文件很多的目录也合并，避免产生大量零散文档。
    if (direct.length > 40 || (direct.length && direct.every((file) => /\.go$/i.test(file.path)))) direct.forEach((file) => add(folder || '.', file));
    else direct.forEach((file) => add(file.path, file));
    for (const [child, items] of children) visit(child, items, /(^|\/)(java|kotlin)$/.test(child) || (packageRoot && passage));
  };
  visit('', codeFiles);
  return groups;
}

function leadingComment(path, text = '') {
  const source = text.replace(/^\uFEFF/, '').replace(/^#!.*\n/, '').trimStart();
  const comment = path.endsWith('.py') ? source.match(/^(?:"""|''')([\s\S]*?)(?:"""|''')/)?.[1] : source.match(/^\/\*\*?([\s\S]*?)\*\//)?.[1] ?? source.match(/^((?:\/\/[^\n]*\n)+)/)?.[1];
  const line = (comment ?? '').split('\n').map((item) => item.replace(/^\s*(?:\*|\/\/+)\s?/, '').trim()).filter((item) => item && !item.startsWith('@')).join(' ');
  return /copyright|license|eslint|generated|@ts-|use (client|strict)|<reference/i.test(line) ? '' : clip(line, 200);
}

function readmeSummary(text = '') {
  return clip(text.split(/\r?\n\s*\r?\n/).map((block) => block.trim()).find((block) => block && !/^(#|<|!\[|\[!|```|[-*|>])/.test(block))?.replace(/\s+/g, ' ') ?? '', 400);
}

// 收集「当前限制」「待办」等章节的列表项，作为有依据的开发方向。
export function documentedGaps(file, text = '') {
  const gaps = [];
  let section = null;
  let fenced = false;
  let item = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; item = null; continue; }
    if (fenced) continue;
    const heading = line.match(/^(#+)\s+(.*?)\s*#*$/);
    if (heading) {
      item = null;
      if (/限制|待办|计划|路线图|未实现|已知问题|\b(limitations?|roadmap|todo|known issues|future work|planned)\b/i.test(heading[2])) section = { level: heading[1].length, title: heading[2] };
      else if (section && heading[1].length <= section.level) section = null;
      continue;
    }
    if (!section) continue;
    const bullet = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[( |x|X)\]\s*)?(.+)/);
    if (bullet) { item = /x/i.test(bullet[1] ?? '') ? null : { file, section: section.title, text: bullet[2] }; if (item) gaps.push(item); }
    else if (item && /^\s+\S/.test(line)) item.text += ` ${line.trim()}`;
    else item = null;
  }
  return gaps.flatMap((gap) => gap.text.split(/[；;]\s*/).map((part) => part.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').replace(/[。.]\s*$/, '').trim()).filter((part) => part.length > 3).map((part) => ({ ...gap, text: clip(part, 160) })));
}

function documentedCommands(text = '') {
  const commands = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    if (!fenced) continue;
    const command = line.replace(/^\s*[$>]\s+/, '').replace(/\s+#.*$/, '').trim();
    if (/^(python3?|uv|poetry|make|just|npm|pnpm|yarn|bun|go|cargo|mvn|gradle|dotnet|bundle|composer|php|\.\/\S+)\s/.test(command) && /test|lint|check|build/i.test(command)) commands.push(command);
  }
  return unique(commands).slice(0, 8);
}

function projectFacts(files) {
  const text = (name) => files.find((file) => file.path === name)?.text;
  const has = (name) => files.some((file) => file.path === name);
  const stack = [];
  const commands = [];
  const known = { react: 'React', vue: 'Vue', svelte: 'Svelte', next: 'Next.js', nuxt: 'Nuxt', express: 'Express', fastify: 'Fastify', '@nestjs/core': 'NestJS', vite: 'Vite', typescript: 'TypeScript', electron: 'Electron', prisma: 'Prisma', tailwindcss: 'Tailwind CSS', zod: 'Zod', vitest: 'Vitest', jest: 'Jest', '@playwright/test': 'Playwright' };
  try {
    const manifest = JSON.parse(text('package.json') ?? '{}');
    const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
    stack.push(...Object.keys(known).filter((key) => Object.hasOwn(dependencies, key)).map((key) => `${known[key]} ${dependencies[key]}`));
    const manager = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm';
    commands.push(...Object.keys(manifest.scripts ?? {}).filter((key) => /^(dev|start|build|test|lint|typecheck|check)(:|$)/.test(key)).slice(0, 12).map((key) => `${manager} run ${key}`));
  } catch { /* package.json 格式错误时跳过，其余信息仍可使用 */ }
  const python = `${text('pyproject.toml') ?? ''}\n${text('requirements.txt') ?? ''}`;
  if (python.trim()) stack.push('Python', ...['django', 'fastapi', 'flask', 'sqlalchemy', 'pydantic', 'pytest'].filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(python)));
  if (/\bpytest\b/i.test(python)) commands.push('pytest');
  if (has('go.mod')) { stack.push(`Go ${text('go.mod')?.match(/^go\s+(\S+)/m)?.[1] ?? ''}`.trim()); commands.push('go build ./...', 'go test ./...'); }
  if (has('Cargo.toml')) { stack.push('Rust'); commands.push('cargo build', 'cargo test'); }
  if (has('pom.xml')) { stack.push('Java / Maven'); commands.push('mvn test'); }
  if (has('build.gradle') || has('build.gradle.kts')) { stack.push('JVM / Gradle'); commands.push('gradle test'); }
  const allCommands = unique([...commands, ...documentedCommands(text('README.md'))]);
  const guidance = files.filter((file) => /^((docs|doc)\/)?[^/]+\.md$/i.test(file.path) && !/^(README|LICENSE|CHANGELOG)/i.test(file.path)).map((file) => file.path);
  const gaps = files.filter((file) => /^((docs|doc)\/)?(README|ROADMAP|TODO)\.md$/i.test(file.path)).flatMap((file) => documentedGaps(file.path, file.text)).slice(0, 12);
  return { stack, commands: allCommands, documents: guidance, gaps, guides: ['CLAUDE.md', 'AGENTS.md', 'CONTRIBUTING.md'].filter(has), summary: readmeSummary(text('README.md')) };
}

// 只列目录与文件数，避免靠后的核心目录因行数限制被截掉；文件清单由模块文档提供。
const listing = (items, size, empty = '未识别') => items.length ? `${items.slice(0, size).join('、')}${items.length > size ? ` 等 ${items.length} 项` : ''}` : empty;

export function analyzeProject(name, inputFiles, truncated = false) {
  const files = inputFiles.filter((file) => !file.path.split('/').slice(0, -1).some(ignoredDirectory)).sort((a, b) => a.path < b.path ? -1 : 1);
  const code = files.filter((file) => isCode(file.path));
  const tests = code.filter((file) => TEST.test(file.path));
  const sources = code.filter((file) => !TEST.test(file.path) && !/(^|\/)[\w.-]+\.config\.[cm]?[jt]s$/.test(file.path));
  if (!sources.length) throw new Error('没有找到可分析的源代码文件，请选择项目根目录。');
  const resolveImports = importResolver(files);
  const imports = new Map(code.map((file) => [file.path, resolveImports(file)]));
  const owner = new Map();
  let modules = [...groupModules(sources)].map(([path, items]) => {
    items.forEach((file) => owner.set(file.path, path));
    const readme = files.find((file) => file.path.toLowerCase() === `${path}/readme.md`.toLowerCase());
    const entry = items.find((file) => /^(index|main|mod|__init__)$/.test(stem(file.path))) ?? items[0];
    return {
      path, files: items.map((file) => file.path),
      symbols: unique(items.flatMap((file) => exportedSymbols(file.path, file.text ?? ''))),
      summary: readmeSummary(readme?.text) || leadingComment(entry.path, entry.text),
      external: unique(items.flatMap((file) => imports.get(file.path).external)),
    };
  });
  for (const module of modules) module.dependsOn = unique(module.files.flatMap((file) => imports.get(file).local.map((target) => owner.get(target)))).filter((path) => path && path !== module.path);
  for (const module of modules) {
    module.usedBy = modules.filter((item) => item.dependsOn.includes(module.path)).map((item) => item.path);
    module.tests = tests.filter((file) => imports.get(file.path).local.some((target) => module.files.includes(target))).map((file) => file.path);
  }
  // 目录内至少两个文件实现同一个基础文件时，视为已有扩展点。
  for (const module of modules) {
    const foundation = module.files.find((file) => /^(base|interface|abstract|protocol|types)$/i.test(stem(file)));
    const implementations = foundation ? module.files.filter((file) => file !== foundation && !/^(index|main|mod|__init__)$/.test(stem(file)) && imports.get(file).local.includes(foundation)) : [];
    if (implementations.length >= 2) module.extension = { base: foundation, implementations };
  }
  // 接口按被调用方提到的次数排序，篇幅有限时优先保留最常用的。
  const textOf = new Map(code.map((file) => [file.path, file.text ?? '']));
  for (const module of modules) {
    const callers = modules.filter((item) => item.dependsOn.includes(module.path)).flatMap((item) => item.files).map((file) => new Set(textOf.get(file).match(/[A-Za-z_$][\w$]*/g)));
    const uses = new Map(module.symbols.map((symbol) => { const name = symbol.match(/^[\w$]+/)[0]; return [symbol, callers.filter((words) => words.has(name)).length]; }));
    module.symbols.sort((x, y) => uses.get(y) - uses.get(x));
  }
  const total = modules.length;
  const weight = (module) => module.usedBy.length * 3 + module.dependsOn.length * 2 + Math.min(module.symbols.length, 10);
  modules = modules.sort((a, b) => weight(b) - weight(a) || (a.path < b.path ? -1 : 1)).slice(0, MAX_MODULES);
  return { name, rootFiles: files.filter((file) => !file.path.includes('/')).map((file) => file.path), fileCount: files.length, moduleCount: total, truncated, modules, ...projectFacts(files) };
}

const strings = z.array(z.string());
// 仅保存分析结果，不保存源代码正文。
export const analysisSchema = z.object({
  name: z.string(), root: z.string().optional(), insights: claudeInsights.optional(), rootFiles: strings, fileCount: z.number(), moduleCount: z.number(), truncated: z.boolean(), stack: strings, commands: strings, guides: strings, documents: strings, gaps: z.array(z.object({ file: z.string(), section: z.string(), text: z.string() })), summary: z.string(),
  modules: z.array(z.object({ path: z.string(), files: strings, symbols: strings, summary: z.string(), external: strings, dependsOn: strings, usedBy: strings, tests: strings, extension: z.object({ base: z.string(), implementations: strings }).optional() })),
});

export const overviewKey = 'project:overview';
export const moduleKey = (path) => `project:module:${path}`;

export function projectDocumentsFor(analysis) {
  const reference = (section, references) => ({ project: analysis.name, references, section });
  const usage = '由项目扫描整理，开发时以当前代码为准。';
  const describe = (module) => analysis.insights && Object.hasOwn(analysis.insights.modules, module.path) ? analysis.insights.modules[module.path] : module.summary;
  const summary = analysis.insights?.summary || analysis.summary;
  const overview = {
    key: overviewKey, kind: 'knowledge', title: `${analysis.name} · 项目概览`, description: summary || `${analysis.moduleCount} 个模块 · ${analysis.fileCount} 个文件`,
    document: reference('项目概览', unique([...analysis.guides, 'README.md', 'package.json', 'go.mod', 'pyproject.toml', 'Cargo.toml'].filter((path) => analysis.rootFiles.includes(path)))),
    content: plain([
      `项目名称：${analysis.name}`, summary && `项目简介：${summary}`, analysis.stack.length && `技术栈：${listing(analysis.stack, 12)}`, analysis.commands.length && `可用命令：${listing(analysis.commands, 8)}`,
      analysis.guides.length && `协作约定文件：${analysis.guides.join('、')}`, `主要模块：${listing(analysis.modules.map((module) => module.path), 20)}`,
    ].filter(Boolean).join('\n')), usage, variables: {}, source: '',
  };
  return [overview, ...analysis.modules.map((module) => ({
    key: moduleKey(module.path), kind: 'knowledge', title: module.path === '.' ? '根目录' : module.path, description: describe(module) || `${module.symbols.length} 个导出 · 被 ${module.usedBy.length} 个模块使用`,
    document: reference('模块文档', module.files.slice(0, 20)),
    content: plain([
      `模块位置：${module.path}`, describe(module) && `模块说明：${describe(module)}`, module.files.length > 1 && `包含文件：${listing(module.files.map(base), 12)}`,
      module.symbols.length && `对外接口：\n${module.symbols.slice(0, 12).map((symbol) => `- ${symbol}`).join('\n')}${module.symbols.length > 12 ? `\n- 另有 ${module.symbols.length - 12} 项` : ''}`,
      module.dependsOn.length && `依赖：${listing(module.dependsOn, 8)}`, module.usedBy.length && `被使用：${listing(module.usedBy, 8)}`, module.tests.length && `相关测试：${listing(module.tests, 5)}`,
    ].filter(Boolean).join('\n')), usage, variables: {}, source: '',
  }))];
}

// 「参考」模块只需要位置、说明和最常用的几个接口。
export function briefDocument(content) {
  const lines = content.split('\n');
  if (!lines[0].startsWith('模块位置：')) return content;
  const start = lines.findIndex((line) => line.startsWith('对外接口：'));
  const symbols = start < 0 ? [] : lines.slice(start + 1).filter((line) => line.startsWith('- ')).slice(0, 4);
  return [...lines.filter((line) => /^模块(位置|说明)：/.test(line)), ...(symbols.length ? ['主要接口：', ...symbols] : [])].join('\n');
}
