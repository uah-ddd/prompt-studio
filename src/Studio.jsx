import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FolderSync, Network, Redo2, Undo2, Workflow, X } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import './studio.css';
import { KnowledgeGraph } from './KnowledgeGraph.jsx';
import { PromptWorkspace } from './PromptWorkspace.jsx';
import { ProjectConnect } from './ProjectConnect.jsx';
import { briefOf, nodeKey } from './meta-prompt.js';
import { addItems, applyIdea, itemsOf, relationOf, removeItem, syncDocuments } from './prompt-items.js';
import { projectDocumentsFor } from './project-scan.js';
import { serviceStatus } from './local-service.js';
import { sameProject, useProject } from './use-project.jsx';
import { useWorkspace } from './use-workspace.js';

function download(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Studio() {
  const [toast, setToast] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pane, setPane] = useState('graph');
  const dialog = useRef(null);
  const fail = (message) => setToast({ message, error: true });
  const { workspace, update, undo, redo, canUndo, canRedo, endGroup, saveError, recoveries, removeRecovery } = useWorkspace(fail);
  const source = useProject({ onError: fail, onReady: (analysis, previous) => {
    if (itemsOf(workspace).length) update((current) => syncDocuments(current, previous ? projectDocumentsFor(previous) : [], projectDocumentsFor(analysis), !previous || sameProject(previous, analysis)));
    setConnecting(false);
    setToast({ message: analysis.insights?.groups.length && !previous?.insights?.groups.length ? '已按功能归类' : `已读取「${analysis.name}」` });
  } });
  const { project, documents } = source;
  const [service, setService] = useState(null);
  useEffect(() => { serviceStatus().then(setService); }, []);
  const brief = briefOf(workspace);

  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 3500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (connecting && project) dialog.current?.showModal(); }, [connecting, project]);
  useEffect(() => {
    const handler = (event) => {
      if (!(event.ctrlKey || event.metaKey) || dialog.current?.open || event.target.closest('input, textarea, select')) return;
      const key = event.key.toLowerCase();
      if (key === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      if (key === 'y') { event.preventDefault(); redo(); }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  });

  function add(key, relation) {
    setDragging(false);
    const item = documents.find((entry) => entry.key === key);
    if (!item && !workspace.nodes.some((node) => nodeKey(node) === key)) return;
    update((current) => addItems(current, documents, { [key]: relation }));
  }
  const selected = new Map(itemsOf(workspace).map((node) => [nodeKey(node), relationOf(workspace, nodeKey(node))]));
  return <div className={`studio ${dragging ? 'is-dragging' : ''}`} onBlurCapture={endGroup}>
    <header className="bar">
      <a className="brand" href="./" aria-label="Prompt Studio"><Workflow size={19} /><span>Prompt Studio</span></a>
      {project && <button className="project" onClick={() => setConnecting(true)} aria-label="更换或重新扫描项目"><strong>{project.name}</strong><span>{project.modules.length} 个功能模块</span><FolderSync size={16} /></button>}
      <div className="bar-end">{saveError && <span className="save-error" role="alert">{saveError}</span>}<button className="icon" aria-label="撤销" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={undo}><Undo2 size={17} /></button><button className="icon" aria-label="重做" title="重做 Ctrl+Shift+Z" disabled={!canRedo} onClick={redo}><Redo2 size={17} /></button><a className="flow-link" href="?view=flow" title="编辑变量、词条和自定义模块">流程编辑器</a></div>
    </header>
    {recoveries.map((item) => <div className="recovery" key={item.name} role="region" aria-label="数据恢复提示"><AlertTriangle size={16} /><span>上次的内容无法读取，{item.original ? '原始数据仍在原位置，自动保存已暂停。' : '原始数据已保留为备份。'}</span><button className="btn small" onClick={() => download(`${item.name}.txt`, item.raw)}>下载原始数据</button>{!item.original && <button className="btn small" onClick={() => removeRecovery(item.name)}>删除备份</button>}</div>)}
    <nav className="pane-switch" aria-label="切换区域"><button aria-pressed={pane === 'graph'} onClick={() => setPane('graph')}>知识图谱</button><button aria-pressed={pane === 'prompt'} onClick={() => setPane('prompt')}>提示词{selected.size > 0 && <b>{selected.size}</b>}</button></nav>
    <main className="panes" data-pane={pane}>
      <section className="pane graph-pane" aria-label="知识图谱">{project ? <KnowledgeGraph project={project} documents={documents} selected={selected} claude={service?.claude} task={source.task} onDescribe={source.describe} onCancel={source.cancel} onAdd={add} onDrag={setDragging} /> : <div className="welcome"><span className="welcome-icon"><Network size={26} /></span><h1>先让 AI 读懂你的项目</h1><p>连接一个本地项目，按功能整理成一张知识图谱。</p><ProjectConnect source={source} service={service} /></div>}</section>
      <section className="pane prompt-pane" aria-label="提示词工作区"><PromptWorkspace workspace={workspace} project={project} claude={service?.claude} task={source.task} onSelect={source.select} onCancel={source.cancel} onAddAll={(relations) => update((current) => addItems(current, documents, relations))} dragging={dragging} onDrag={setDragging} onAdd={add} onRemove={(id) => update((current) => removeItem(current, id))} onIdea={(idea) => update((current) => applyIdea(current, documents, idea))} onBrief={(patch) => update((current) => ({ ...current, brief: { ...briefOf(current), ...patch } }), `brief:${Object.keys(patch)[0]}`)} onDownload={(text) => download(`${brief.name.trim().replace(/[\\/:*?"<>|]/g, '-') || 'module'}.prompt.md`, text)} /></section>
    </main>
    {connecting && project && <dialog ref={dialog} onClose={() => setConnecting(false)} aria-labelledby="connect-title"><header><h2 id="connect-title">更换或重新扫描项目</h2><button className="icon" aria-label="关闭" onClick={() => dialog.current.close()}><X size={18} /></button></header><ProjectConnect source={source} service={service} /></dialog>}
    {source.picker}
    {toast && <div className={`toast ${toast.error ? 'error' : ''}`} role={toast.error ? 'alert' : 'status'}>{toast.error ? <AlertTriangle size={17} /> : <Check size={17} />}{toast.message}</div>}
  </div>;
}
