import React, { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, addEdge, applyNodeChanges, applyEdgeChanges, useReactFlow } from '@xyflow/react';
import { AlertTriangle, ArrowUpRight, BookOpen, Box, Braces, Check, ChevronDown, Clipboard, Code2, Download, FileText, FolderOpen, Globe2, GripVertical, Layers3, LayoutGrid, Link2, Maximize2, MoreHorizontal, MousePointer2, Plus, Redo2, Search, Settings2, Sparkles, Undo2, Upload, Workflow, X, Trash2, Copy, CircleHelp } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import './style.css';
import './interactions.css';
import './knowledge.css';
import { categories, templates, initialWorkspace, makeNode, orderedNodes, variableNames, resolveValues, capacityError, MAX_NODES, compile, parseWorkspace, arrangeNodes, workspaceIssues } from './model.js';
import { acceptRecommendation, getRecommendations, recommendationPlacement } from './recommendations.js';
import { DocumentSource, SuggestionPanel } from './KnowledgePanel.jsx';
import { BlockWorkspace } from './BlockWorkspace.jsx';
import { entriesFor, withEntries } from './entries.js';
import { loadStored, listRecoveries } from './storage.js';
import './block-workspace.css';
import { ModuleStudio, ProjectScanButton } from './ModuleStudio.jsx';
import { analysisSchema, analyzeProject, projectDocumentsFor } from './project-scan.js';
import { readDirectoryHandle, readFileList } from './read-project.js';
import { analyzeWithClaude, scanPath } from './local-service.js';
import { briefOf, nodeKey } from './meta-prompt.js';
import './module-studio.css';

const storageKey = 'prompt-studio-workspace-v1';
const libraryKey = 'prompt-studio-library-v1';
const projectKey = 'prompt-studio-project-v1';
const unwritable = '原始数据无法备份，为避免覆盖已暂停保存。请下载原始数据或释放浏览器空间后刷新。';
const kindIcons = { basic: Box, knowledge: BookOpen, resource: Globe2, suggestion: Sparkles };
const templateIcons = { role: Sparkles, task: MousePointer2, format: Braces, constraints: Settings2, project: FolderOpen, guide: BookOpen, docs: FileText, tool: Link2 };

const NodeActions = createContext(null);
function PromptNode({ id, data, selected }) {
  const Icon = kindIcons[data.kind];
  const openMenu = useContext(NodeActions);
  return <article className={`prompt-node ${data.kind} ${selected ? 'selected' : ''}`}>
    <Handle type="target" position={Position.Left} />
    <div className="node-top"><span className="node-icon"><Icon size={17} /></span><span>{data.document ? '项目文档' : categories[data.kind].label}</span><button className="node-more icon-button nodrag nopan" aria-label={`${data.title || '未命名模块'}操作菜单`} onClick={(event) => { event.stopPropagation(); openMenu(id, event); }}><MoreHorizontal size={17} /></button></div>
    <h3 title={data.title}>{data.title || '未命名模块'}</h3><p>{data.content || '点击模块，填写提示词正文。'}</p>
    <div className="node-bottom"><span><Check size={12} /> {data.content.trim() ? '已配置' : '待填写'}</span><span>{variableNames([{ data }]).length ? `${variableNames([{ data }]).length} 个变量` : '文本模块'}</span></div>
    <Handle type="source" position={Position.Right} />
  </article>;
}
const nodeTypes = { prompt: PromptNode };

function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 分析结果可以重新扫描得到，无法读取时直接忽略。
function loadProject() {
  try { return analysisSchema.parse(JSON.parse(localStorage.getItem(projectKey))); }
  catch { return null; }
}

function App() {
  const [stored] = useState(() => ({
    workspace: loadStored(localStorage, storageKey, parseWorkspace, initialWorkspace),
    library: loadStored(localStorage, libraryKey, (raw) => parseWorkspace(raw).nodes, () => []),
  }));
  const [recoveries, setRecoveries] = useState(() => [
    ...listRecoveries(localStorage, [storageKey, libraryKey]),
    ...[[storageKey, stored.workspace], [libraryKey, stored.library]].filter(([, item]) => !item.writable).map(([name]) => ({ name, raw: localStorage.getItem(name), original: true })),
  ]);
  const [workspace, setWorkspace] = useState(stored.workspace.value);
  const [selectedId, setSelectedId] = useState('role');
  const [focusedId, setFocusedId] = useState(null);
  const [tab, setTab] = useState('config');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [libraryScope, setLibraryScope] = useState('general');
  const [dismissedSuggestions, setDismissedSuggestions] = useState([]);
  const [format, setFormat] = useState('markdown');
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');
  const notifyError = (message) => setToast({ message, error: true });
  const [saveError, setSaveError] = useState('');
  const [history, setHistory] = useState({ past: [], future: [] });
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [menu, setMenu] = useState(null);
  const [showMinimap, setShowMinimap] = useState(true);
  const [canvasMode, setCanvasMode] = useState('pan');
  const [connectTarget, setConnectTarget] = useState('');
  const [draft, setDraft] = useState({ title: '', kind: 'basic', key: '', value: '' });
  const [formError, setFormError] = useState('');
  const [libraryHidden, setLibraryHidden] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState(stored.library.value);
  const [project, setProject] = useState(loadProject);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [claudeProgress, setClaudeProgress] = useState(null);
  const claudeController = useRef(null);
  const directoryInput = useRef(null);
  const fileInput = useRef(null);
  const dragSnapshot = useRef(null);
  const editGroup = useRef(null);
  const canvasRef = useRef(null);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const scannedDocuments = useMemo(() => project ? projectDocumentsFor(project) : [], [project]);
  const documentTemplates = project ? scannedDocuments : templates.filter((template) => template.document);
  const selected = workspace.nodes.find((node) => node.id === selectedId);
  const focused = workspace.nodes.find((node) => node.id === focusedId);
  const names = variableNames(workspace.nodes);
  const values = resolveValues(workspace);
  const issues = workspaceIssues(workspace);
  const suggestions = getRecommendations(workspace);
  const selectedNodes = workspace.nodes.filter((node) => node.selected);
  const selectedEdges = workspace.edges.filter((edge) => edge.selected);
  let output = '';
  let outputError = '';
  try { output = compile(workspace, format); } catch (error) { outputError = error.message; }

  useEffect(() => {
    if (!stored.workspace.writable) { setSaveError(unwritable); return; }
    try { localStorage.setItem(storageKey, JSON.stringify(workspace)); setSaveError(''); }
    catch (error) { setSaveError(`保存失败：${error.message}`); }
  }, [workspace, stored]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!modal) return;
    const previous = document.activeElement;
    const dialog = document.querySelector('[role="dialog"]');
    dialog.querySelector('button, input, select')?.focus();
    const handler = (event) => {
      if (event.key === 'Escape') setModal(null);
      if (event.key !== 'Tab') return;
      const controls = [...dialog.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter((element) => !element.disabled);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handler);
    return () => { document.removeEventListener('keydown', handler); previous?.focus(); };
  }, [modal]);

  // 返回 false 表示超过数量上限，内容没有改变。
  const commit = useCallback((next, group = null) => {
    const limit = capacityError(workspace, next);
    if (limit) { notifyError(limit); return false; }
    if (!group || editGroup.current !== group) setHistory((current) => ({ past: [...current.past.slice(-49), workspace], future: [] }));
    editGroup.current = group;
    setWorkspace(next);
    return true;
  }, [workspace]);

  function undo() {
    if (!history.past.length) return;
    editGroup.current = null;
    setWorkspace(history.past.at(-1));
    setSelectedId(history.past.at(-1).nodes.find((node) => node.selected)?.id ?? history.past.at(-1).nodes[0]?.id);
    setHistory({ past: history.past.slice(0, -1), future: [workspace, ...history.future] });
  }
  function redo() {
    if (!history.future.length) return;
    editGroup.current = null;
    setWorkspace(history.future[0]);
    setSelectedId(history.future[0].nodes.find((node) => node.selected)?.id ?? history.future[0].nodes[0]?.id);
    setHistory({ past: [...history.past, workspace], future: history.future.slice(1) });
  }
  function addModule(key, position) {
    const bounds = canvasRef.current.getBoundingClientRect();
    const location = position ?? screenToFlowPosition({ x: bounds.x + bounds.width * 0.35, y: bounds.y + bounds.height * 0.4 });
    if (!position) while (workspace.nodes.some((node) => Math.abs(node.position.x - location.x) < 35 && Math.abs(node.position.y - location.y) < 35)) { location.x += 45; location.y += 45; }
    const saved = savedTemplates.find((node) => node.id === key);
    const scanned = scannedDocuments.find((item) => item.key === key);
    const node = scanned ? documentNode(scanned, location) : saved ? { ...structuredClone(saved), id: crypto.randomUUID(), position: location } : makeNode(key, location);
    if (!commit({ ...workspace, nodes: [...workspace.nodes.map((item) => ({ ...item, selected: false })), { ...node, selected: true }] })) return;
    setSelectedId(node.id);
    setTab('config');
    setLibraryOpen(false);
    setInspectorOpen(true);
    setToast(`已添加「${node.data.title}」`);
  }
  function documentNode({ key, ...data }, position) {
    return { id: crypto.randomUUID(), type: 'prompt', position, data: { ...structuredClone(data), templateKey: key } };
  }
  async function analyze(read) {
    setScanning(true); setScanError('');
    try {
      const analysis = await read();
      setProject(analysis); setLibraryScope('project');
      try { localStorage.setItem(projectKey, JSON.stringify(analysis)); setToast(`已分析「${analysis.name}」，生成 ${analysis.modules.length + 1} 个文档模块`); }
      catch { notifyError('项目分析完成，但浏览器空间不足，刷新后需要重新扫描。'); }
    } catch (error) {
      if (error.name !== 'AbortError') { const message = `项目分析失败：${error.message}`; setScanError(message); notifyError(message); }
    } finally { setScanning(false); }
  }
  const analyzeFiles = ({ name, files, truncated }) => analyzeProject(name, files, truncated);
  function scanWithClaude(path, goal) {
    const controller = new AbortController();
    claudeController.current = controller;
    setClaudeProgress({ startedAt: Date.now(), count: 0, target: '' });
    return analyze(async () => {
      const { analysis } = await analyzeWithClaude({ path, goal, signal: controller.signal, onProgress: ({ tool, target }) => setClaudeProgress((current) => ({ ...current, count: current.count + (tool === 'start' ? 0 : 1), target })) });
      return analysis;
    }).finally(() => setClaudeProgress(null));
  }
  function scanProject() {
    if (window.showDirectoryPicker) analyze(async () => analyzeFiles(await readDirectoryHandle(await window.showDirectoryPicker({ mode: 'read' }))));
    else directoryInput.current.click();
  }
  function forgetProject() {
    try { localStorage.removeItem(projectKey); setProject(null); setToast('已移除扫描结果，画布中的文档保持不变'); }
    catch (error) { notifyError(`移除失败：${error.message}`); }
  }
  function updateBrief(patch) { commit({ ...workspace, brief: { ...briefOf(workspace), ...patch } }, `brief:${Object.keys(patch)[0]}`); }
  function addDocuments(keys, patch) {
    const present = new Set(workspace.nodes.map(nodeKey));
    const left = workspace.nodes.length ? Math.min(...workspace.nodes.map((node) => node.position.x)) : 40;
    const top = workspace.nodes.length ? Math.max(...workspace.nodes.map((node) => node.position.y)) + 155 : 70;
    const added = documentTemplates.filter((item) => keys.includes(item.key) && !present.has(item.key)).map((item, index) => documentNode(item, { x: left + index * 260, y: top }));
    commit({ ...workspace, nodes: [...workspace.nodes, ...added], ...(patch ? { brief: { ...briefOf(workspace), ...patch } } : {}) });
  }
  function applyIdea(idea) {
    const brief = briefOf(workspace);
    addDocuments(Object.keys(idea.relations), { name: brief.name.trim() ? brief.name : idea.patch.name, inputs: brief.inputs.trim() ? brief.inputs : idea.patch.inputs ?? '', outputs: brief.outputs.trim() ? brief.outputs : idea.patch.outputs ?? '', goal: brief.goal.trim() ? `${brief.goal.trimEnd()}\n\n${idea.patch.goal}` : idea.patch.goal, relations: { ...brief.relations, ...idea.relations } });
  }
  function updateData(patch) {
    commit({ ...workspace, nodes: workspace.nodes.map((node) => node.id === selectedId ? { ...node, data: { ...node.data, ...patch } } : node) }, `${selectedId}:${Object.keys(patch)[0]}`);
  }
  function focusModule(id) {
    setSelectedId(id); setFocusedId(id); setMenu(null);
    setWorkspace((current) => ({ ...current, nodes: current.nodes.map((node) => ({ ...node, selected: node.id === id })), edges: current.edges.map((edge) => ({ ...edge, selected: false })) }));
  }
  function leaveFocus() { setFocusedId(null); setLibraryOpen(false); setInspectorOpen(false); }
  function updateFocused(data, group) {
    commit({ ...workspace, nodes: workspace.nodes.map((node) => node.id === focusedId ? { ...node, data } : node) }, group ? `${focusedId}:${group}` : null);
  }
  function removeSelected() {
    commit({ ...workspace, nodes: workspace.nodes.filter((node) => node.id !== selectedId), edges: workspace.edges.filter((edge) => edge.source !== selectedId && edge.target !== selectedId) });
    setSelectedId(null);
  }
  function duplicateSelected() {
    const node = { ...structuredClone(selected), id: crypto.randomUUID(), selected: true, position: { x: selected.position.x + 40, y: selected.position.y + 240 } };
    if (!commit({ ...workspace, nodes: [...workspace.nodes.map((item) => ({ ...item, selected: false })), node] })) return;
    setSelectedId(node.id);
  }
  function validConnection(connection) {
    if (connection.source === connection.target || workspace.edges.some((edge) => edge.source === connection.source && edge.target === connection.target)) return false;
    try { orderedNodes(workspace.nodes, [...workspace.edges, { ...connection, id: 'candidate' }]); return true; }
    catch { return false; }
  }
  async function importFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const imported = parseWorkspace(await file.text());
      commit(imported);
      setFocusedId(null);
      setSelectedId(imported.nodes[0]?.id);
      setToast('工作流已导入');
      setTimeout(() => fitView({ padding: 0.2 }), 100);
    } catch (error) { setModal({ type: 'error', message: `无法导入工作流：${error.message}` }); }
    event.target.value = '';
  }
  async function copyOutput() {
    try { await navigator.clipboard.writeText(output); setToast('Prompt 已复制到剪贴板'); }
    catch { notifyError('复制失败，浏览器未允许访问剪贴板。可以在「导出 Prompt」中下载文件。'); }
  }
  const allTemplates = [...templates.filter((template) => !project || !template.document), ...scannedDocuments, ...savedTemplates.map((node) => ({ ...node.data, key: node.id, custom: true }))];
  const visibleTemplates = allTemplates.filter((template) => (libraryScope === 'project' ? !!template.document : !template.document) && (libraryScope === 'project' || category === 'all' || template.kind === category) && `${template.title}${template.description}${template.document?.references.join(' ') ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  function applySuggestion(key) {
    let next;
    try { next = acceptRecommendation(workspace, key); }
    catch (error) { notifyError(error.message); return; }
    if (!commit(next)) return;
    setSelectedId(next.nodes.at(-1).id);
    setModal(null);
    setTab('suggestions'); setInspectorOpen(true); setLibraryOpen(false);
    setToast(`已加入「${next.nodes.at(-1).data.title}」并完成连接`);
    setTimeout(() => fitView({ padding: 0.2, duration: 250, maxZoom: 1 }), 60);
  }

  function selectModule(id) {
    setSelectedId(id);
    setWorkspace((current) => ({ ...current, nodes: current.nodes.map((node) => ({ ...node, selected: node.id === id })), edges: current.edges.map((edge) => ({ ...edge, selected: false })) }));
    setTab('config'); setInspectorOpen(true); setLibraryOpen(false); setMenu(null); setConnectTarget('');
  }
  function openNodeMenu(id, event) {
    event.preventDefault();
    selectModule(id);
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ id, x: Math.max(8, Math.min(event.clientX || rect.x, window.innerWidth - 210)), y: Math.max(8, Math.min(event.clientY || rect.bottom, window.innerHeight - 260)) });
  }
  function deleteSelection() {
    const ids = new Set(selectedNodes.map((node) => node.id));
    if (!ids.size && !selectedEdges.length) return;
    commit({ ...workspace, nodes: workspace.nodes.filter((node) => !ids.has(node.id)), edges: workspace.edges.filter((edge) => !edge.selected && !ids.has(edge.source) && !ids.has(edge.target)) });
    if (ids.has(selectedId)) setSelectedId(null);
    setToast(`已删除 ${ids.size} 个模块和 ${selectedEdges.length} 条选中连接`);
  }
  function saveWorkflow() {
    download(`${workspace.name || 'prompt'}.workflow.json`, JSON.stringify(parseWorkspace(JSON.stringify(workspace)), null, 2), 'application/json');
    setToast('工作流文件已导出');
  }
  function writeLibrary(nodes) {
    if (!stored.library.writable) { notifyError(unwritable); return false; }
    if (nodes.length > MAX_NODES && nodes.length > savedTemplates.length) { notifyError(`模块库最多保存 ${MAX_NODES} 个模块，请先移除不需要的模块。`); return false; }
    try { localStorage.setItem(libraryKey, JSON.stringify({ version: 1, name: '我的模块', nodes, edges: [], values: {} })); return true; }
    catch (error) { notifyError(`模块库保存失败：${error.message}`); return false; }
  }
  function removeRecovery(name) {
    if (!window.confirm('删除后无法恢复这份原始数据。确定删除备份吗？')) return;
    try { localStorage.removeItem(name); setRecoveries(recoveries.filter((item) => item.name !== name)); }
    catch (error) { notifyError(`删除备份失败：${error.message}`); }
  }
  function saveModule() {
    const node = { ...structuredClone(selected), id: crypto.randomUUID() };
    const allContent = entriesFor(selected).map((entry) => entry.content).join('\n');
    node.data.variables = resolveValues(workspace, variableNames([{ data: { content: allContent } }]));
    const next = [...savedTemplates, node];
    if (!writeLibrary(next)) return;
    setSavedTemplates(next); setMenu(null); setToast('已保存到模块库');
  }
  function removeTemplate(id) {
    const next = savedTemplates.filter((node) => node.id !== id);
    if (!writeLibrary(next)) return;
    setSavedTemplates(next); setToast('已移除保存的模块');
  }
  function locateIssue(issue) {
    setModal(null);
    setFocusedId(null);
    if (issue.nodeId) { selectModule(issue.nodeId); setTimeout(() => document.querySelector(issue.field === 'content' ? '#prompt-content' : `[data-field="${issue.field}"]`)?.focus(), 50); }
    else if (issue.field === 'name') document.querySelector('.project-name').focus();
    else if (issue.field === 'variable') { setTab('variables'); setInspectorOpen(true); setLibraryOpen(false); setTimeout(() => document.querySelector(`[data-variable="${issue.key}"]`)?.focus(), 50); }
    else { setLibraryOpen(true); setLibraryHidden(false); setInspectorOpen(false); }
  }
  function openForm(type) { setFormError(''); setDraft({ title: '', kind: 'basic', key: '', value: '' }); setModal({ type }); setMenu(null); }
  function createCustom() {
    if (!draft.title.trim()) { setFormError('请填写模块名称'); return; }
    const node = makeNode('constraints', screenToFlowPosition({ x: canvasRef.current.getBoundingClientRect().x + 100, y: canvasRef.current.getBoundingClientRect().y + 170 }));
    node.data = { title: draft.title.trim(), kind: draft.kind, description: '自定义提示词模块', content: '', usage: '', source: '', variables: {} };
    if (!commit({ ...workspace, nodes: [...workspace.nodes.map((item) => ({ ...item, selected: false })), { ...node, selected: true }] })) return;
    setSelectedId(node.id); setTab('config'); setInspectorOpen(true); setLibraryOpen(false); setModal(null);
    setTimeout(() => document.querySelector('#prompt-content')?.focus(), 50);
  }
  function insertVariable() {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(draft.key)) { setFormError('变量名称需要以英文字母或下划线开头，包含英文字母、数字或下划线。'); return; }
    const node = workspace.nodes.find((item) => item.id === modal.nodeId);
    if (!node) throw new Error('请选择需要插入变量的模块。');
    const content = `{{${draft.key}}}`;
    const data = node.data.entries ? withEntries(node.data, [...entriesFor(node), { id: crypto.randomUUID(), title: draft.key, content, enabled: true }]) : { ...node.data, content: `${node.data.content}${node.data.content ? '\n' : ''}${content}` };
    commit({ ...workspace, nodes: workspace.nodes.map((item) => item.id === node.id ? { ...item, data } : item), values: { ...workspace.values, [draft.key]: names.includes(draft.key) ? values[draft.key] : draft.value } });
    setModal(null); setToast('变量已插入正文');
  }
  useEffect(() => {
    const handler = (event) => {
      const typing = event.target.closest('input, textarea, select, [contenteditable="true"]');
      const modifier = event.ctrlKey || event.metaKey;
      if (event.key === 'Escape' && !modal) { setMenu(null); setLibraryOpen(false); setInspectorOpen(false); }
      if (modal) return;
      if (modifier && event.key.toLowerCase() === 's') { event.preventDefault(); saveWorkflow(); return; }
      if (typing) return;
      if (modifier && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      if (modifier && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
      if (focused) return;
      if (modifier && event.key.toLowerCase() === 'd' && selected) { event.preventDefault(); duplicateSelected(); }
      if (modifier && event.key.toLowerCase() === 'a') { event.preventDefault(); setWorkspace((current) => ({ ...current, nodes: current.nodes.map((node) => ({ ...node, selected: true })) })); }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelection(); }
      if (event.key.toLowerCase() === 'f' && !modifier) fitView({ padding: 0.2, duration: 250 });
      if (event.key === '?') setModal({ type: 'help' });
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  });

  return <NodeActions.Provider value={openNodeMenu}><div className="app-shell" onBlurCapture={() => { editGroup.current = null; }}>
    <aside className="rail">
      <button className="brand-mark" aria-label="适应全部模块" onClick={() => fitView({ padding: 0.2, duration: 250 })}><Workflow size={23} /></button>
      <button className="rail-button active" title="流程编辑器" aria-label="流程编辑器" onClick={() => { leaveFocus(); setTab('config'); }}><LayoutGrid size={21} /></button>
      <button className="rail-button" title="导入工作流" aria-label="导入工作流" onClick={() => fileInput.current.click()}><FolderOpen size={21} /></button>
      <button className="rail-button" title="使用指南" aria-label="使用指南" onClick={() => setModal({ type: 'help' })}><BookOpen size={21} /></button>
      <div className="rail-bottom"><button className="rail-button" aria-label="帮助" onClick={() => setModal({ type: 'help' })}><CircleHelp size={20} /></button><span className="avatar">YO</span></div>
    </aside>

    <main className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><span className="product-name">Prompt Studio<span className="beta">BETA</span></span><span className="breadcrumb-divider">/</span><span className="workspace-label">个人工作空间</span><button className="icon-button" aria-label="工作流操作" onClick={() => setModal({ type: 'workspace' })}><ChevronDown size={13} /></button></div>
        <div className="topbar-right"><span className="local-badge"><span /> 本地工作空间</span><button className="icon-button" aria-label="使用指南" onClick={() => setModal({ type: 'help' })}><CircleHelp size={18} /></button><span className="avatar small">YO</span></div>
      </header>
      <div className="projectbar">
        <div className="project-heading"><span className="project-icon"><Workflow size={22} /></span><div><input className="project-name" aria-label="工作流名称" value={workspace.name} onChange={(event) => commit({ ...workspace, name: event.target.value }, 'workspace-name')} /><div className="project-subtitle">把想法连接起来，让每一次提问更有方向。</div></div></div>
        <div className="project-actions"><span className={`save-status ${saveError ? 'error' : ''}`}><span />{saveError || '已自动保存'}</span><button className="button quiet" onClick={() => { setFocusedId(null); setTab('preview'); setInspectorOpen(true); }}><Code2 size={16} />预览</button><button className="button quiet" onClick={() => setModal({ type: 'develop' })}><Sparkles size={16} />开发新模块</button><button className="button primary" onClick={() => setModal({ type: 'export' })}><Download size={16} />导出 Prompt<ChevronDown size={13} /></button></div>
      </div>
      {recoveries.length > 0 && <section className="recovery-banner" aria-label="数据恢复提示">{recoveries.map((item) => <div key={item.name}><AlertTriangle size={15} /><span>{item.name.startsWith(libraryKey) ? '保存的模块库' : '上次的工作流'}无法读取，{item.original ? '原始数据仍在原位置，自动保存已暂停。' : '已使用默认内容启动，原始数据保留在备份中。'}</span><button onClick={() => download(`${item.name}.txt`, item.raw, 'text/plain')}>下载原始数据</button>{!item.original && <button onClick={() => removeRecovery(item.name)}>删除备份</button>}</div>)}</section>}
      {focused && <BlockWorkspace key={focused.id} node={focused} workspace={workspace} onData={updateFocused} onValue={(key, value) => commit({ ...workspace, values: { ...workspace.values, [key]: value } }, `value:${key}`)} onBack={leaveFocus} onSelectNode={focusModule} onUndo={undo} onRedo={redo} canUndo={!!history.past.length} canRedo={!!history.future.length} />}
      <div className="editor-layout" style={focused ? { display: 'none' } : undefined}>
        <aside className={`library ${libraryOpen ? 'mobile-open' : ''} ${libraryHidden ? 'library-hidden' : ''}`}>
          <div className="panel-heading"><h2>模块库 <span>{allTemplates.length}</span></h2><button className="icon-button" aria-label="关闭模块库" onClick={() => { setLibraryOpen(false); setLibraryHidden(true); }}><X size={17} /></button></div>
          <p className="panel-description">拖入画布，组合你的专属 Prompt</p>
          <label className="search-box"><Search size={16} /><input placeholder="搜索模块…" aria-label="搜索模块" value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button aria-label="清除搜索" onClick={() => setSearch('')}><X size={13} /></button>}</label>
          <div className="library-sources" role="group" aria-label="模块来源"><button aria-pressed={libraryScope === 'general'} className={libraryScope === 'general' ? 'active' : ''} onClick={() => setLibraryScope('general')}>通用模块</button><button aria-pressed={libraryScope === 'project'} className={libraryScope === 'project' ? 'active' : ''} onClick={() => setLibraryScope('project')}><BookOpen size={12} />项目文档</button></div>
          {libraryScope === 'general' ? <div className="category-tabs">{[['all', '全部'], ['basic', '基础'], ['knowledge', '知识'], ['resource', '资源'], ['suggestion', '建议']].map(([value, label]) => <button key={value} className={category === value ? 'active' : ''} onClick={() => setCategory(value)}>{label}</button>)}</div> : <div className="project-library-header"><strong>{project?.name ?? 'Prompt Studio'}</strong><p>{project ? '由本地扫描生成，拖入画布组织成新模块的背景资料。' : '编辑器自身的示例文档。扫描你的项目后，这里会显示它的模块文档。'}</p><div className="library-scan"><ProjectScanButton project={project} scanning={scanning} onScan={scanProject} />{project && <button className="button quiet" onClick={forgetProject}>移除</button>}</div><div className="project-files">{documentTemplates.length} DOCUMENT BLOCKS</div></div>}
          <div className="template-list">
            {Object.entries(categories).map(([kind, details]) => {
              const items = visibleTemplates.filter((template) => template.kind === kind);
              if (!items.length) return null;
              return <section className="template-section" key={kind}><div className="section-label"><span className={`category-dot ${kind}`} />{details.label}<span>{items.length}</span></div>{items.map((template) => {
                const Icon = templateIcons[template.key] ?? kindIcons[kind];
                return <div className={`template-entry ${template.document ? 'has-preview' : ''}`} key={template.key}><button className={`template-card ${kind}`} draggable onDragStart={(event) => { event.dataTransfer.setData('application/prompt-template', template.key); event.dataTransfer.effectAllowed = 'copy'; }} onClick={() => addModule(template.key)} aria-label={`添加${template.title}`}><span className="template-icon"><Icon size={18} /></span><span className="template-text"><strong>{template.title}{template.custom && <em>我的</em>}</strong><small>{template.description}</small></span><GripVertical size={15} className="grip" /></button>{template.document && <button className="template-preview" aria-label={`预览${template.title}`} onClick={() => setModal({ type: 'document', template })}><FileText size={14} /></button>}{template.custom && <button className="remove-template icon-button" aria-label={`移除已保存模块${template.title}`} onClick={() => removeTemplate(template.key)}><X size={13} /></button>}</div>;
              })}</section>;
            })}
            {!visibleTemplates.length && <p className="empty-search">没有找到相关模块</p>}
          </div>
          <button className="button custom-module" onClick={() => openForm('custom')}><Plus size={15} />创建自定义模块</button>
          <button className="library-tip" onClick={() => setModal({ type: 'help' })}><span className="tip-icon"><Sparkles size={18} /></span><strong>一个模块，无限种组合</strong><span>像搭积木一样，构建更好的 Prompt。</span><span className="tip-link">了解模块的使用方法 <ArrowUpRight size={13} /></span></button>
          <button className="import-button" onClick={() => fileInput.current.click()}><Upload size={15} />导入工作流<span>JSON</span></button>
        </aside>

        <section className="canvas-section" aria-label="Prompt 流程画布">
          <div className="canvas-toolbar"><div className="canvas-tabs"><button className="icon-button" aria-label="打开模块库" onClick={() => { setLibraryHidden(false); setLibraryOpen(true); setInspectorOpen(false); }}><Layers3 size={16} /></button><button className="active" onClick={() => { setInspectorOpen(false); setLibraryOpen(false); }}><Workflow size={15} /><span className="canvas-tab-label">流程画布</span></button><button className="suggestion-trigger" aria-label="打开模块建议" onClick={() => { setTab('suggestions'); setInspectorOpen(true); setLibraryOpen(false); }}><Sparkles size={15} />建议<span>{suggestions.filter((item) => !dismissedSuggestions.includes(item.key)).length}</span></button><button aria-label="打开工作流变量" onClick={() => { setTab('variables'); setInspectorOpen(true); setLibraryOpen(false); }}><Braces size={15} /><span>{names.length}</span></button></div><div className="history-actions"><button className="icon-button" aria-label="撤销" title="撤销 · Ctrl+Z" disabled={!history.past.length} onClick={undo}><Undo2 size={16} /></button><button className="icon-button" aria-label="重做" title="重做 · Ctrl+Shift+Z" disabled={!history.future.length} onClick={redo}><Redo2 size={16} /></button><button className="icon-button" aria-label="适应画布" title="适应画布 · F" onClick={() => fitView({ padding: 0.18, duration: 300, maxZoom: 1 })}><Maximize2 size={16} /></button><button className="icon-button" aria-label="画布设置" onClick={() => setModal({ type: 'canvas' })}><Settings2 size={16} /></button></div></div>
          <div ref={canvasRef} className="canvas-body" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={(event) => { event.preventDefault(); const key = event.dataTransfer.getData('application/prompt-template'); if (allTemplates.some((template) => template.key === key)) addModule(key, screenToFlowPosition({ x: event.clientX, y: event.clientY })); }}>
            <div className="canvas-caption"><span className="canvas-tag">PROMPT FLOW</span><h2>流程组合</h2><p>组合几个模块，点击任意模块编辑内容词条。</p></div>
            <ReactFlow nodes={workspace.nodes} edges={workspace.edges} nodeTypes={nodeTypes} onNodeContextMenu={(event, node) => openNodeMenu(node.id, event)} onNodeClick={(event, node) => { setSelectedId(node.id); setTab('config'); setInspectorOpen(true); setLibraryOpen(false); setConnectTarget(''); if (!event.shiftKey && !event.ctrlKey && !event.metaKey) focusModule(node.id); }} onEdgeClick={() => { setSelectedId(null); setInspectorOpen(false); }} onPaneClick={() => { setSelectedId(null); setInspectorOpen(false); setMenu(null); }} selectionOnDrag={canvasMode === 'select'} panOnDrag={canvasMode === 'pan'} multiSelectionKeyCode="Shift" onNodesChange={(changes) => {
              setWorkspace((current) => ({ ...current, nodes: applyNodeChanges(changes, current.nodes) }));
            }} onEdgesChange={(changes) => setWorkspace((current) => ({ ...current, edges: applyEdgeChanges(changes, current.edges) }))} onNodeDragStart={() => { dragSnapshot.current = workspace; }} onNodeDragStop={() => { const snapshot = dragSnapshot.current; if (snapshot) setHistory((current) => ({ past: [...current.past.slice(-49), snapshot], future: [] })); dragSnapshot.current = null; }} onConnect={(connection) => commit({ ...workspace, edges: addEdge(connection, workspace.edges) })} isValidConnection={validConnection} onConnectEnd={(_, state) => { if (!state.isValid && state.toNode) setToast('无法连接：请检查重复连接、自身连接或循环关系'); }} fitView fitViewOptions={{ padding: 0.18, maxZoom: 1 }} minZoom={0.25} maxZoom={1.8} defaultEdgeOptions={{ type: 'smoothstep', style: { stroke: '#a79ed8', strokeWidth: 1.6 }, markerEnd: { type: 'arrowclosed', color: '#a79ed8' } }} deleteKeyCode={null} proOptions={{ hideAttribution: true }}>
              <Background color="#d6d8e2" gap={20} size={1} /><Controls showInteractive={false} />{showMinimap && <MiniMap nodeColor={(node) => categories[node.data.kind].color} maskColor="rgba(246,247,250,0.7)" pannable zoomable />}
            </ReactFlow>
            {!workspace.nodes.length && <button className="empty-canvas" onClick={() => addModule('role')}><Plus size={26} /><strong>添加第一个模块</strong><span>从角色设定开始你的 Prompt</span></button>}
            <div className="canvas-help"><MousePointer2 size={13} /><span>拖动模块 · 连接圆点 · 滚轮缩放</span></div>
            {(selectedNodes.length > 1 || selectedEdges.length > 0) && <div className="selection-bar"><span>已选择 {selectedNodes.length} 个模块 · {selectedEdges.length} 条连接</span><button aria-label="删除选中内容" onClick={deleteSelection}><Trash2 size={14} />删除</button></div>}
            <button className="mobile-library button" onClick={() => { setLibraryOpen(!libraryOpen); setLibraryHidden(false); setInspectorOpen(false); }}><Plus size={16} />添加模块</button>
          </div>
          <footer className="canvas-footer"><span><span className="live-dot" />{workspace.nodes.length} 个模块<span className="footer-separator">/</span>{workspace.edges.length} 条连接</span><button className={issues.length ? 'validation-warning' : 'validation-ready'} onClick={() => setModal({ type: 'check' })}>{issues.length ? `${issues.length} 项待完善` : '可以导出'}<Check size={12} /></button></footer>
        </section>

        <aside className={`inspector ${inspectorOpen ? 'mobile-open' : ''}`}>
          <div className="inspector-tabs">{[['config', '模块配置'], ['suggestions', '建议'], ['variables', '变量'], ['preview', '预览']].map(([value, label]) => <button key={value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>{label}</button>)}<button className="mobile-close icon-button" aria-label="关闭配置" onClick={() => setInspectorOpen(false)}><X size={16} /></button></div>
          <div className="inspector-content">
            {tab === 'suggestions' && <SuggestionPanel workspace={workspace} dismissed={dismissedSuggestions} onDismiss={(key) => setDismissedSuggestions([...dismissedSuggestions, key])} onRestore={() => setDismissedSuggestions([])} onIntent={(intent) => commit({ ...workspace, intent }, 'workspace-intent')} onPreview={(template) => setModal({ type: 'document', template, recommendation: true })} onAccept={applySuggestion} />}
            {tab === 'config' && (selected ? <>
              <div className={`selected-module ${selected.data.kind}`}><span className="template-icon">{React.createElement(kindIcons[selected.data.kind], { size: 22 })}</span><div><h2>{selected.data.title}</h2><span>{categories[selected.data.kind].label}</span></div><span className="version">v1.0</span></div>
              {selected.data.document && <DocumentSource document={selected.data.document} />}
              <button className="button secondary full-width focus-module-button" onClick={() => focusModule(selected.id)}><FileText size={14} />聚焦词条编辑</button>
              <label className="field-label">模块名称<input data-field="title" aria-invalid={!selected.data.title.trim()} value={selected.data.title} onChange={(event) => updateData({ title: event.target.value })} /></label>
              <label className="field-label">模块说明<input value={selected.data.description} onChange={(event) => updateData({ description: event.target.value })} /></label>
              <div className="field-label content-label"><label htmlFor="prompt-content">提示词内容 <span>*</span></label><span className="code-badge">TEXT</span></div>
              <div className="code-editor"><textarea id="prompt-content" readOnly={!!selected.data.entries} aria-invalid={!selected.data.content.trim()} spellCheck="false" value={selected.data.content} onChange={(event) => updateData({ content: event.target.value })} /></div>
              {selected.data.entries && <p className="field-hint">正文由启用词条组合，点击「聚焦词条编辑」调整内容。</p>}
              <div className="content-tools"><span>{selected.data.content.length} 字符</span><button onClick={() => { openForm('variable'); setModal({ type: 'variable', nodeId: selected.id }); }}><Plus size={12} />插入变量</button></div>
              <p className="field-hint">使用 <code>{'{{variable}}'}</code> 插入可复用的变量</p>
              {selected.data.kind === 'resource' && <label className="field-label">资源地址<input data-field="source" type="url" placeholder="https://…" value={selected.data.source} onChange={(event) => updateData({ source: event.target.value })} /></label>}
              <div className="divider" />
              <label className="field-label usage-label"><span><BookOpen size={14} />使用说明</span><textarea rows="4" value={selected.data.usage} onChange={(event) => updateData({ usage: event.target.value })} /></label>
              <div className="divider" />
              <div className="variable-heading"><span><Braces size={15} />模块变量</span><span>{variableNames([selected]).length}</span></div>
              {variableNames([selected]).map((key) => <label key={key} className="field-label variable-field"><code>{key}</code><input value={values[key]} onChange={(event) => commit({ ...workspace, values: { ...workspace.values, [key]: event.target.value } }, `value:${key}`)} placeholder="填写变量值" /></label>)}
              {!variableNames([selected]).length && <p className="field-hint">在正文中添加变量即可在这里填写。</p>}
              <div className="divider" /><div className="variable-heading"><span><Link2 size={15} />模块连接</span></div>
              <div className="connection-list">{workspace.edges.filter((edge) => edge.source === selected.id || edge.target === selected.id).map((edge) => <div className="connection-row" key={edge.id}><span>{edge.target === selected.id ? '来自' : '前往'}</span><button onClick={() => selectModule(edge.target === selected.id ? edge.source : edge.target)}>{workspace.nodes.find((node) => node.id === (edge.target === selected.id ? edge.source : edge.target))?.data.title || '未命名模块'}</button><button className="icon-button" aria-label={`删除连接${edge.id}`} onClick={() => commit({ ...workspace, edges: workspace.edges.filter((item) => item.id !== edge.id) })}><X size={13} /></button></div>)}</div>
              <div className="connection-add"><select aria-label="连接到模块" value={connectTarget} onChange={(event) => setConnectTarget(event.target.value)}><option value="">选择后续模块</option>{workspace.nodes.filter((node) => validConnection({ source: selected.id, target: node.id })).map((node) => <option key={node.id} value={node.id}>{node.data.title || '未命名模块'}</option>)}</select><button className="button secondary" disabled={!connectTarget || !validConnection({ source: selected.id, target: connectTarget })} onClick={() => { if (!commit({ ...workspace, edges: addEdge({ source: selected.id, target: connectTarget }, workspace.edges) })) return; setConnectTarget(''); setToast('模块已连接'); }}>连接</button></div>
              <button className="save-module-button" onClick={saveModule}><BookOpen size={14} />保存到模块库</button>
              <div className="config-note"><span className="note-dot" /><span>修改会自动保存，并同步到 Prompt 预览。</span></div>
            </> : <div className="inspector-empty"><Settings2 size={30} /><h3>选择一个模块</h3><p>点击画布上的模块，编辑提示词和使用说明。</p></div>)}
            {tab === 'variables' && <><div className="section-intro"><Braces size={22} /><h2>工作流变量</h2><p>同名变量共享一个值，导出时自动填入每个模块。</p></div>{names.map((key) => <div key={key}><label className="field-label variable-field"><code>{key}</code><input data-variable={key} aria-invalid={!values[key].trim()} value={values[key]} onChange={(event) => commit({ ...workspace, values: { ...workspace.values, [key]: event.target.value } }, `value:${key}`)} /></label><div className="variable-references">{workspace.nodes.filter((node) => variableNames([node]).includes(key)).map((node) => <button key={node.id} onClick={() => selectModule(node.id)}>{node.data.title || '未命名模块'}<ArrowUpRight size={10} /></button>)}</div></div>)}{!names.length && <div className="variable-empty"><Braces size={25} /><p>当前模块没有变量。</p><span>选择模块，在提示词内容下方点击「插入变量」。</span></div>}</>}
            {tab === 'preview' && <><div className="section-intro"><Code2 size={22} /><h2>Prompt 预览</h2><p>按照连接关系排列。并行模块按照加入顺序组合。</p></div><FormatControl format={format} setFormat={setFormat} />{outputError ? <p className="error-box">{outputError}</p> : <pre className="preview-output">{output}</pre>}<button className="button primary full-width" disabled={!!outputError} onClick={copyOutput}><Clipboard size={15} />复制 Prompt</button></>}
          </div>
          {tab === 'config' && selected && <div className="inspector-footer"><button className="button quiet" onClick={duplicateSelected}><Copy size={14} />复制模块</button><button className="icon-button delete-button" aria-label="删除模块" onClick={removeSelected}><Trash2 size={16} /></button></div>}
        </aside>
      </div>
    </main>
    <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={importFile} />
    <input ref={directoryInput} data-project-directory type="file" webkitdirectory="" multiple className="hidden" onChange={(event) => { const files = [...event.target.files]; event.target.value = ''; if (files.length) analyze(async () => analyzeFiles(await readFileList(files))); }} />
    {menu && <><div className="menu-dismiss" onClick={() => setMenu(null)} /><div className="node-menu" role="menu" style={{ left: menu.x, top: menu.y }} onKeyDown={(event) => { const buttons = [...event.currentTarget.querySelectorAll('button')]; const index = buttons.indexOf(document.activeElement); if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length].focus(); } if (event.key === 'Tab') setMenu(null); }}><span>模块操作</span><button role="menuitem" autoFocus onClick={() => { selectModule(menu.id); document.querySelector('#prompt-content')?.focus(); }}><Settings2 size={14} />编辑模块</button><button role="menuitem" onClick={() => { duplicateSelected(); setMenu(null); }}><Copy size={14} />复制模块<kbd>Ctrl D</kbd></button><button role="menuitem" onClick={saveModule}><BookOpen size={14} />保存到模块库</button><button role="menuitem" className="danger-action" onClick={() => { removeSelected(); setMenu(null); }}><Trash2 size={14} />删除模块<kbd>Delete</kbd></button></div></>}
    {toast && <div className={`toast ${toast.error ? 'toast-error' : ''}`} role={toast.error ? 'alert' : 'status'}>{toast.error ? <AlertTriangle size={17} /> : <Check size={17} />}{toast.message ?? toast}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}><section className={`modal ${{ export: 'export-modal', develop: 'studio-modal' }[modal.type] ?? ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-heading"><div><span className="eyebrow">PROMPT STUDIO</span><h2 id="modal-title">{modal.type === 'document' ? modal.template.title : { develop: '开发新模块', export: '让你的 Prompt 开始工作', help: '从模块到完整 Prompt', error: '文件导入失败', custom: '创建自定义模块', variable: '插入变量', canvas: '画布设置', workspace: '工作流管理', check: '导出检查' }[modal.type]}</h2></div><button className="icon-button" aria-label="关闭弹窗" onClick={() => setModal(null)}><X size={20} /></button></div>
      {modal.type === 'document' && <>{modal.template.document && <DocumentSource document={modal.template.document} />}<p className="document-usage"><strong>使用说明：</strong>{modal.template.usage}</p><pre className="document-preview">{modal.template.content}</pre>{modal.recommendation && <p className="document-usage">加入位置：{recommendationPlacement(workspace, modal.template.key)}</p>}<div className="document-preview-actions"><button className="button quiet" onClick={() => setModal(null)}>返回编辑器</button><button className="button primary" onClick={() => { if (modal.recommendation) applySuggestion(modal.template.key); else { addModule(modal.template.key); setModal(null); } }}><Plus size={15} />{modal.recommendation ? '采纳并连接' : '添加到画布'}</button></div></>}
      {modal.type === 'develop' && <ModuleStudio workspace={workspace} project={project} documents={documentTemplates} scanning={scanning} scanError={scanError} progress={claudeProgress} onScan={scanProject} onScanPath={(path) => analyze(() => scanPath(path))} onClaude={scanWithClaude} onCancel={() => claudeController.current.abort()} onBrief={updateBrief} onAddDocuments={(keys) => addDocuments(keys)} onRemoveNode={(id) => commit({ ...workspace, nodes: workspace.nodes.filter((node) => node.id !== id), edges: workspace.edges.filter((edge) => edge.source !== id && edge.target !== id) })} onApplyIdea={applyIdea} onDownload={(text) => download(`${briefOf(workspace).name.trim().replace(/[\\/:*?"<>|]/g, '-') || 'module'}.prompt.md`, text, 'text/markdown')} />}
      {modal.type === 'custom' && <form onSubmit={(event) => { event.preventDefault(); createCustom(); }}><p className="modal-description">创建属于项目的提示词模块，填写完成后可以保存到模块库反复使用。</p><label className="field-label">自定义模块名称<input autoFocus value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="例如：代码审阅规范" /></label><label className="field-label">模块类型<select value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value })}>{Object.entries(categories).map(([key, value]) => <option value={key} key={key}>{value.label}</option>)}</select></label>{formError && <p role="alert" className="error-box">{formError}</p>}<button className="button primary full-width" type="submit"><Plus size={15} />创建模块</button></form>}
      {modal.type === 'variable' && <form onSubmit={(event) => { event.preventDefault(); insertVariable(); }}><p className="modal-description">变量会插入提示词正文末尾。同名变量沿用工作流中的已有数值。</p><label className="field-label">变量名称<input value={draft.key} onChange={(event) => setDraft({ ...draft, key: event.target.value })} placeholder="例如：project_name" list="existing-variables" /></label><datalist id="existing-variables">{names.map((key) => <option key={key} value={key} />)}</datalist><label className="field-label">变量值<input disabled={names.includes(draft.key)} value={names.includes(draft.key) ? values[draft.key] : draft.value} onChange={(event) => setDraft({ ...draft, value: event.target.value })} /></label>{formError && <p role="alert" className="error-box">{formError}</p>}<button className="button primary full-width" type="submit">插入正文</button></form>}
      {modal.type === 'canvas' && <div className="settings-list"><div><section><strong>自动排列</strong><p>根据连接顺序排列模块，保留提示词内容与连接。</p></section><button className="button secondary" disabled={!workspace.nodes.length} onClick={() => { commit({ ...workspace, nodes: arrangeNodes(workspace.nodes, workspace.edges) }); setModal(null); setTimeout(() => fitView({ padding: 0.2, duration: 250 }), 60); }}>排列模块</button></div><div><section><strong>画布操作</strong><p>选择平移画布或拖动鼠标框选模块。</p></section><select aria-label="画布操作模式" value={canvasMode} onChange={(event) => setCanvasMode(event.target.value)}><option value="pan">平移画布</option><option value="select">框选模块</option></select></div><div><section><strong>小地图</strong><p>显示画布中的全部模块位置。</p></section><button className={`toggle ${showMinimap ? 'on' : ''}`} role="switch" aria-label="显示小地图" aria-checked={showMinimap} onClick={() => setShowMinimap(!showMinimap)}><span /></button></div></div>}
      {modal.type === 'workspace' && <div className="workspace-options"><button onClick={saveWorkflow}><Download size={20} /><span><strong>保存工作流文件</strong><small>保存模块、连接、变量与位置</small></span><ArrowUpRight size={16} /></button><button onClick={() => { setModal(null); fileInput.current.click(); }}><Upload size={20} /><span><strong>导入工作流文件</strong><small>导入后可通过撤销恢复当前内容</small></span><ArrowUpRight size={16} /></button><button onClick={() => { commit({ version: 1, name: '未命名工作流', nodes: [], edges: [], values: {} }); setSelectedId(null); setModal(null); setInspectorOpen(false); setToast('已创建空白工作流，可通过撤销恢复'); }}><Plus size={20} /><span><strong>新建空白工作流</strong><small>从空白画布开始设计</small></span><ArrowUpRight size={16} /></button></div>}
      {(modal.type === 'check' || (modal.type === 'export' && issues.length > 0)) && <div className="issue-list">{issues.length ? <><p>点击检查项，前往对应位置补充内容。</p>{issues.map((issue, index) => <button key={index} onClick={() => locateIssue(issue)}><span>{index + 1}</span>{issue.message}<ArrowUpRight size={14} /></button>)}</> : <div className="check-success"><Check size={25} /><h3>全部内容已准备就绪</h3><p>{workspace.nodes.length} 个模块，{names.length} 个变量。</p><button className="button primary" onClick={() => setModal({ type: 'export' })}>前往导出</button></div>}</div>}
      {modal.type === 'export' && <><p className="modal-description">导出已经填入变量的提示词，或保存可以继续编辑的工作流。</p><FormatControl format={format} setFormat={setFormat} />{outputError ? <p className="error-box">{outputError}</p> : <pre className="export-preview">{output}</pre>}<div className="export-meta"><span>{workspace.nodes.length} 个模块 · {names.length} 个变量</span><span>{output.length.toLocaleString()} 字符</span></div><div className="modal-actions"><button className="button quiet" onClick={() => { const clean = parseWorkspace(JSON.stringify(workspace)); download(`${workspace.name || 'prompt'}.workflow.json`, JSON.stringify(clean, null, 2), 'application/json'); setToast('工作流文件已导出'); }}><Workflow size={15} />保存工作流</button><div><button className="button secondary" disabled={!!outputError} onClick={copyOutput}><Copy size={15} />复制</button><button className="button primary" disabled={!!outputError || !workspace.name.trim()} onClick={() => { download(`${workspace.name}.${format === 'json' ? 'json' : 'md'}`, output, format === 'json' ? 'application/json' : 'text/markdown'); setToast('Prompt 文件已导出'); }}><Download size={15} />下载 Prompt</button></div></div></>}
      {modal.type === 'help' && <div className="help-content"><div><span>01</span><section><h3>添加模块</h3><p>点击模块库中的卡片，或将卡片拖入画布。每个模块都可以编辑正文、使用说明与变量。</p></section></div><div><span>02</span><section><h3>连接与配置</h3><p>从模块右侧圆点拖向另一模块左侧圆点。连接决定导出顺序，循环连接会被阻止。并行模块按照加入顺序组合。</p></section></div><div><span>03</span><section><h3>复用项目知识</h3><p>使用项目使用指南说明能力的适用场景、输入和操作步骤。外部资源支持资源地址和手动提供的参考正文。</p></section></div><div><span>04</span><section><h3>导出与继续编辑</h3><p>填写全部变量后，导出 Markdown 或 JSON Prompt。保存工作流会保留模块与连接，可通过「导入工作流」继续编辑。编辑内容自动保存在当前浏览器。</p></section></div></div>}
      {modal.type === 'error' && <p className="error-box">{modal.message}</p>}
      {modal.type === 'help' && <div className="shortcut-list"><h3>快捷键</h3>{[['撤销 / 重做', 'Ctrl Z / Ctrl Shift Z'], ['复制选中模块', 'Ctrl D'], ['选择全部模块', 'Ctrl A'], ['删除选中内容', 'Delete'], ['保存工作流文件', 'Ctrl S'], ['适应全部模块', 'F'], ['关闭弹窗和面板', 'Esc']].map(([label, keys]) => <div key={label}><span>{label}</span><kbd>{keys}</kbd></div>)}<p>Mac 使用 Command 代替 Ctrl。按住 Shift 点击可选择多个模块。输入框内保留文字编辑快捷键。</p></div>}
    </section></div>}
  </div></NodeActions.Provider>;
}

function FormatControl({ format, setFormat }) {
  return <div className="format-control"><button className={format === 'markdown' ? 'active' : ''} onClick={() => setFormat('markdown')}><FileText size={14} />Markdown<span>.md</span></button><button className={format === 'json' ? 'active' : ''} onClick={() => setFormat('json')}><Braces size={14} />JSON<span>.json</span></button></div>;
}

createRoot(document.getElementById('root')).render(<ReactFlowProvider><App /></ReactFlowProvider>);
