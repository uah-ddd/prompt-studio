import { ignoredDirectory, needsText, MAX_FILES } from './project-scan.js';

// 只读取代码与清单文件的内容；其余文件仅记录路径。内容留在当前页面内存中，不会上传。
async function toEntry(path, getFile) {
  if (!needsText(path, 0)) return { path };
  const file = await getFile();
  return needsText(path, file.size) ? { path, text: await file.text() } : { path };
}

async function readAll(pending) {
  const files = [];
  for (let index = 0; index < pending.length; index += 50) files.push(...await Promise.all(pending.slice(index, index + 50).map(([path, getFile]) => toEntry(path, getFile))));
  return files;
}

export async function readDirectoryHandle(root) {
  const pending = [];
  const queue = [['', root]];
  let truncated = false;
  while (queue.length && !truncated) {
    const [prefix, handle] = queue.shift();
    for await (const [name, child] of handle.entries()) {
      if (child.kind === 'directory') { if (!ignoredDirectory(name)) queue.push([`${prefix}${name}/`, child]); }
      else if (pending.length >= MAX_FILES) { truncated = true; break; }
      else pending.push([`${prefix}${name}`, () => child.getFile()]);
    }
  }
  return { name: root.name, files: await readAll(pending), truncated };
}

export async function readFileList(list) {
  const all = [...list];
  const name = all[0].webkitRelativePath.split('/')[0];
  const usable = all.map((file) => [file.webkitRelativePath.split('/').slice(1).join('/'), async () => file]).filter(([path]) => !path.split('/').slice(0, -1).some(ignoredDirectory));
  return { name, files: await readAll(usable.slice(0, MAX_FILES)), truncated: usable.length > MAX_FILES };
}
