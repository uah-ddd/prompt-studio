import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { ignoredDirectory, needsText, MAX_FILES } from '../src/project-scan.js';

export async function projectRoot(input) {
  const value = typeof input === 'string' ? input.trim().replace(/^"(.*)"$/, '$1') : '';
  if (!value || !isAbsolute(value)) throw new Error('请填写项目的完整路径，例如 M:\\my-project。');
  const root = resolve(value);
  if (dirname(root) === root) throw new Error('请选择具体的项目目录，不能使用磁盘根目录。');
  const info = await stat(root).catch(() => null);
  if (!info?.isDirectory()) throw new Error('目录不存在或无法访问。');
  return root;
}

// 不跟随符号链接，避免读取项目以外的内容。
export async function scanDirectory(root) {
  const files = [];
  const queue = [''];
  let truncated = false;
  while (queue.length && !truncated) {
    const prefix = queue.shift();
    for (const entry of await readdir(`${root}/${prefix}`, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!ignoredDirectory(entry.name)) queue.push(`${prefix}${entry.name}/`); continue; }
      if (!entry.isFile()) continue;
      if (files.length >= MAX_FILES) { truncated = true; break; }
      const path = `${prefix}${entry.name}`;
      const readable = needsText(path, 0) && needsText(path, (await stat(`${root}/${path}`)).size);
      files.push(readable ? { path, text: await readFile(`${root}/${path}`, 'utf8') } : { path });
    }
  }
  return { name: basename(root), files, truncated };
}
