import { useEffect, useRef, useState } from 'react';
import { capacityError, initialWorkspace, parseWorkspace } from './model.js';
import { listRecoveries, loadStored } from './storage.js';

const storageKey = 'prompt-studio-workspace-v1';
const unwritable = '原始数据无法备份，为避免覆盖已暂停保存。';
const blank = () => ({ ...initialWorkspace(), name: '新的开发任务', nodes: [], edges: [], values: {} });

export function useWorkspace(onError) {
  const [stored] = useState(() => loadStored(localStorage, storageKey, parseWorkspace, blank));
  const [recoveries, setRecoveries] = useState(() => [...listRecoveries(localStorage, [storageKey]), ...(stored.writable ? [] : [{ name: storageKey, raw: localStorage.getItem(storageKey), original: true }])]);
  const [{ workspace, past, future }, setState] = useState({ workspace: stored.value, past: [], future: [] });
  const [saveError, setSaveError] = useState('');
  const group = useRef(null);
  useEffect(() => {
    if (!stored.writable) { setSaveError(unwritable); return; }
    try { localStorage.setItem(storageKey, JSON.stringify(workspace)); setSaveError(''); }
    catch (error) { setSaveError(`保存失败：${error.message}`); }
  }, [workspace, stored]);

  // change 接收最新内容并返回新内容；同一 name 的连续输入合并为一次撤销。
  function update(change, name = null) {
    const next = change(workspace);
    const limit = capacityError(workspace, next);
    if (limit) { onError(limit); return false; }
    const merge = name && group.current === name;
    group.current = name;
    setState((current) => { const value = change(current.workspace); return { workspace: value, past: merge ? current.past : [...current.past.slice(-49), current.workspace], future: [] }; });
    return true;
  }
  const undo = () => { group.current = null; setState((current) => current.past.length ? { workspace: current.past.at(-1), past: current.past.slice(0, -1), future: [current.workspace, ...current.future] } : current); };
  const redo = () => { group.current = null; setState((current) => current.future.length ? { workspace: current.future[0], past: [...current.past, current.workspace], future: current.future.slice(1) } : current); };
  function removeRecovery(name) {
    if (!window.confirm('删除后无法恢复这份原始数据。确定删除备份吗？')) return;
    try { localStorage.removeItem(name); setRecoveries((current) => current.filter((item) => item.name !== name)); }
    catch (error) { onError(`删除备份失败：${error.message}`); }
  }
  return { workspace, update, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0, endGroup: () => { group.current = null; }, saveError, recoveries, removeRecovery };
}
