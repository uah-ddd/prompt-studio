import React, { useMemo, useRef, useState } from 'react';
import { analysisSchema, analyzeProject, projectDocumentsFor } from './project-scan.js';
import { readDirectoryHandle, readFileList } from './read-project.js';
import { analyzeWithClaude, scanPath } from './local-service.js';

const projectKey = 'prompt-studio-project-v1';

// 分析结果可以重新扫描得到，无法读取时直接忽略。
function loadProject() {
  try { return analysisSchema.parse(JSON.parse(localStorage.getItem(projectKey))); }
  catch { return null; }
}
const analyzeFiles = ({ name, files, truncated }) => analyzeProject(name, files, truncated);

export function useProject({ onReady, onError }) {
  const [project, setProject] = useState(loadProject);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const controller = useRef(null);
  const input = useRef(null);
  const latest = useRef({});
  latest.current = { onReady, onError, project };
  const documents = useMemo(() => project ? projectDocumentsFor(project) : [], [project]);

  async function analyze(read) {
    setScanning(true); setError('');
    try {
      const analysis = await read();
      const previous = latest.current.project;
      setProject(analysis);
      latest.current.onReady(analysis, previous);
      try { localStorage.setItem(projectKey, JSON.stringify(analysis)); }
      catch { latest.current.onError('项目分析完成，但浏览器空间不足，刷新后需要重新扫描。'); }
    } catch (failure) {
      if (failure.name !== 'AbortError') { const message = `项目分析失败：${failure.message}`; setError(message); latest.current.onError(message); }
    } finally { setScanning(false); }
  }
  function pick() {
    if (window.showDirectoryPicker) analyze(async () => analyzeFiles(await readDirectoryHandle(await window.showDirectoryPicker({ mode: 'read' }))));
    else input.current.click();
  }
  function scanWithClaude(path, goal) {
    controller.current = new AbortController();
    setProgress({ startedAt: Date.now(), count: 0, target: '' });
    return analyze(async () => (await analyzeWithClaude({ path, goal, signal: controller.current.signal, onProgress: ({ tool, target }) => setProgress((current) => ({ ...current, count: current.count + (tool === 'start' ? 0 : 1), target })) })).analysis).finally(() => setProgress(null));
  }
  function forget() { localStorage.removeItem(projectKey); setProject(null); }
  const picker = <input ref={input} data-project-directory type="file" webkitdirectory="" multiple style={{ display: 'none' }} onChange={(event) => { const files = [...event.target.files]; event.target.value = ''; if (files.length) analyze(async () => analyzeFiles(await readFileList(files))); }} />;
  return { project, documents, scanning, error, progress, picker, pick, scanPath: (path) => analyze(() => scanPath(path)), scanWithClaude, cancel: () => controller.current?.abort(), forget };
}
