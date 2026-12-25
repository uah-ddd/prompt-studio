import React, { useMemo, useRef, useState } from 'react';
import { analysisSchema, analyzeProject, projectDocumentsFor } from './project-scan.js';
import { readDirectoryHandle, readFileList } from './read-project.js';
import { askClaude, scanPath } from './local-service.js';
import { skeleton } from './claude-analysis.js';

const projectKey = 'prompt-studio-project-v1';

// 分析结果可以重新扫描得到，无法读取时直接忽略。
function loadProject() {
  try { return analysisSchema.parse(JSON.parse(localStorage.getItem(projectKey))); }
  catch { return null; }
}
const analyzeFiles = ({ name, files, truncated }) => analyzeProject(name, files, truncated);

export const sameProject = (a, b) => a.name === b.name && (!a.root || !b.root || a.root === b.root);

export function useProject({ onReady, onError }) {
  const [project, setProject] = useState(loadProject);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [task, setTask] = useState(null);
  const controller = useRef(null);
  const input = useRef(null);
  const latest = useRef({});
  latest.current = { onReady, onError, project };
  const documents = useMemo(() => project ? projectDocumentsFor(project) : [], [project]);

  function apply(analysis, previous) {
    setProject(analysis);
    latest.current.onReady(analysis, previous);
    try { localStorage.setItem(projectKey, JSON.stringify(analysis)); }
    catch { latest.current.onError('项目分析完成，但浏览器空间不足，刷新后需要重新扫描。'); }
  }
  async function analyze(read) {
    setScanning(true); setError('');
    try {
      const previous = latest.current.project;
      const scanned = await read();
      // 同一项目重新扫描时沿用已有的模块说明，避免重复消耗 token。
      apply(previous?.insights && sameProject(previous, scanned) ? { ...scanned, insights: previous.insights } : scanned, previous);
    } catch (failure) {
      if (failure.name !== 'AbortError') { const message = `项目分析失败：${failure.message}`; setError(message); latest.current.onError(message); }
    } finally { setScanning(false); }
  }
  function pick() {
    if (window.showDirectoryPicker) analyze(async () => analyzeFiles(await readDirectoryHandle(await window.showDirectoryPicker({ mode: 'read' }))));
    else input.current.click();
  }
  async function ask(kind, goal = '') {
    const current = project;
    controller.current = new AbortController();
    setTask(kind);
    try { return await askClaude({ task: kind, project: current.name, goal, modules: skeleton(current) }, controller.current.signal); }
    catch (failure) { if (failure.name !== 'AbortError') latest.current.onError(failure.message); return null; }
    finally { setTask(null); }
  }
  async function describe() {
    const current = project;
    const result = await ask('describe');
    if (result) apply({ ...current, insights: { summary: result.summary, modules: result.modules, cost: result.cost } }, current);
  }
  const select = async (goal) => (await ask('select', goal))?.modules ?? null;
  function forget() { localStorage.removeItem(projectKey); setProject(null); }
  const picker = <input ref={input} data-project-directory type="file" webkitdirectory="" multiple style={{ display: 'none' }} onChange={(event) => { const files = [...event.target.files]; event.target.value = ''; if (files.length) analyze(async () => analyzeFiles(await readFileList(files))); }} />;
  return { project, documents, scanning, error, task, picker, pick, scanPath: (path) => analyze(() => scanPath(path)), describe, select, cancel: () => controller.current?.abort(), forget };
}
