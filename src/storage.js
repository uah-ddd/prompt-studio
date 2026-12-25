const recoveryMark = '-recovery-';

// 读取浏览器保存的数据。无法解析时先备份原始字符串，再使用默认内容。
// writable 为 false 表示原始数据没有其他副本，调用方不能覆盖该键。
export function loadStored(storage, key, parse, fallback) {
  let raw;
  try { raw = storage.getItem(key); }
  catch { return { value: fallback(), writable: true }; }
  if (!raw) return { value: fallback(), writable: true };
  try { return { value: parse(raw), writable: true }; }
  catch {
    try {
      const saved = listRecoveries(storage, [key]).some((item) => item.raw === raw);
      if (!saved) storage.setItem(`${key}${recoveryMark}${crypto.randomUUID()}`, raw);
      return { value: fallback(), writable: true };
    } catch { return { value: fallback(), writable: false }; }
  }
}

export function listRecoveries(storage, keys) {
  try {
    return Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((name) => keys.some((key) => name.startsWith(`${key}${recoveryMark}`)))
      .sort()
      .map((name) => ({ name, raw: storage.getItem(name) }));
  } catch { return []; }
}
