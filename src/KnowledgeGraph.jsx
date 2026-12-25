import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { Check, GripVertical, Plus, Search, Sparkles, X } from 'lucide-react';
import { COLUMN, NODE_HEIGHT, NODE_WIDTH, buildGraph, neighbours } from './knowledge-graph.js';
import { relations } from './meta-prompt.js';
import { overviewKey } from './project-scan.js';
import { estimateTokens, tokenLabel } from './tokens.js';

export const dragType = 'application/x-prompt-module';
export const shortRelations = { upstream: '上游', downstream: '下游', modify: '需要修改', reference: '参考' };
const handle = { left: '50%', top: '50%', opacity: 0, pointerEvents: 'none' };

function ModuleNode({ data }) {
  const { item, relation, tone, active, onDrag, onAdd, onHover } = data;
  return <div className={`graph-node nopan ${item.path ? '' : 'overview'} ${tone} ${active ? 'active' : ''} ${relation ? `in-prompt rel-${relation}` : ''}`} data-group={item.group % 6} data-module={item.path || 'overview'} draggable title={item.path || item.label} onMouseEnter={() => onHover(item.key)} onMouseLeave={() => onHover(null)}
    onDragStart={(event) => { event.dataTransfer.setData(dragType, item.key); event.dataTransfer.effectAllowed = 'copyMove'; onDrag(true); }} onDragEnd={() => onDrag(false)}>
    <Handle type="target" position={Position.Top} style={handle} isConnectable={false} /><Handle type="source" position={Position.Bottom} style={handle} isConnectable={false} />
    <div className="graph-title"><GripVertical size={14} className="grip" /><strong>{item.label}</strong>{relation ? <Check size={16} className="graph-check" /> : <button className="graph-add" aria-label={`加入${item.label}`} onClick={(event) => { event.stopPropagation(); onAdd(item.key); }}><Plus size={16} /></button>}</div>
    {item.path && <><p>{data.description}</p><small>{relation ? `已加入 · ${shortRelations[relation]}` : `${item.count} 个文件`}</small></>}
  </div>;
}
const nodeTypes = { module: ModuleNode };

function Details({ document, module, relation, onClose, onAdd, onOpen }) {
  const list = (title, items) => items?.length > 0 && <section><h4>{title}</h4><ul>{items.slice(0, 8).map((item) => <li key={item}>{item}</li>)}</ul></section>;
  const links = (title, items) => items?.length > 0 && <section><h4>{title}</h4><div className="link-list">{items.map((path) => <button key={path} onClick={() => onOpen(path)}>{path}</button>)}</div></section>;
  return <aside className="graph-details" aria-label="模块详情">
    <header><div><h3>{document.title}</h3><p>{document.description}</p><small>{tokenLabel(estimateTokens(document.content))}</small></div><button className="icon" aria-label="关闭模块详情" onClick={onClose}><X size={17} /></button></header>
    <div className="details-body">{module ? <><section><h4>包含文件</h4>{module.members.map((file) => <details className="file" key={file.path}><summary><strong>{file.path}</strong>{file.summary && <span>{file.summary}</span>}</summary>{file.symbols.length > 0 && <ul>{file.symbols.slice(0, 12).map((symbol) => <li key={symbol}><code>{symbol}</code></li>)}</ul>}</details>)}</section>{links('依赖', module.dependsOn)}{links('被使用', module.usedBy)}{list('相关测试', module.tests)}</> : <pre>{document.content}</pre>}</div>
    <footer><span>加入提示词</span>{Object.keys(shortRelations).map((key) => <button key={key} className={`pill rel-${key}`} aria-pressed={relation === key} aria-label={`将${document.title}设为${shortRelations[key]}`} title={relations[key]} onClick={() => onAdd(key)}>{shortRelations[key]}</button>)}</footer>
  </aside>;
}

function Graph({ project, documents, selected, claude, task, onDescribe, onCancel, onAdd, onDrag }) {
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 600);
  const graph = useMemo(() => buildGraph(project, narrow ? 1 : undefined), [project, narrow]);
  const [hovered, setHovered] = useState(null);
  const [opened, setOpened] = useState(null);
  const [query, setQuery] = useState('');
  const { fitView, getViewport, setViewport } = useReactFlow();
  const box = useRef(null);
  useEffect(() => { setOpened(null); setHovered(null); }, [graph]);
  // 面板尺寸变化（窗口缩放、手机切换页签）后重新适应图谱。
  useEffect(() => {
    let timer;
    const observer = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => {
      const width = box.current?.clientWidth;
      if (!width) return;
      setNarrow(width <= 600);
      // 窄屏按宽度显示并从顶部开始，上下拖动浏览；缩到一屏会看不清文字。
      if (width <= 600) { const zoom = Math.min(1, width / (COLUMN + 30)); setViewport({ x: width / 2 - NODE_WIDTH / 2 * zoom, y: 72, zoom }); }
      else fitView({ padding: 0.08, maxZoom: 1 });
    }, 80); });
    observer.observe(box.current);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [fitView, setViewport, graph]);

  // 详情面板会遮住右侧，打开时把当前节点移到仍可见的区域。
  useEffect(() => {
    const node = graph.nodes.find((item) => item.key === opened);
    const width = box.current?.clientWidth ?? 0;
    if (!node || width <= 600) return;
    const view = getViewport();
    const right = (node.position.x + NODE_WIDTH) * view.zoom + view.x;
    const limit = width - 360;
    if (right > limit) setViewport({ ...view, x: view.x - (right - limit) }, { duration: 220 });
  }, [opened, graph, getViewport, setViewport]);

  const focus = hovered ?? opened;
  const near = focus ? neighbours(graph.edges, focus) : null;
  const text = query.trim().toLowerCase();
  const byKey = useMemo(() => new Map(documents.map((item) => [item.key, item])), [documents]);
  const searchable = useMemo(() => new Map(project.modules.map((unit) => [unit.path, `${unit.path} ${unit.summary} ${unit.members.map((file) => `${file.path} ${file.summary} ${file.symbols.join(' ')}`).join(' ')}`.toLowerCase()])), [project]);
  const matches = (item) => (searchable.get(item.path) ?? item.label).includes(text);
  const tone = (item) => {
    if (text) return matches(item) ? 'match' : 'dim';
    if (!focus || item.key === focus) return '';
    return near.uses.has(item.key) ? 'uses' : near.usedBy.has(item.key) ? 'used-by' : 'dim';
  };
  const nodes = graph.nodes.map((item) => ({ id: item.key, type: 'module', position: item.position, width: item.path ? NODE_WIDTH : 176, height: item.path ? NODE_HEIGHT : 44, data: { item, description: byKey.get(item.key)?.description, relation: selected.get(item.key), tone: tone(item), active: item.key === opened, onDrag, onAdd: (key) => onAdd(key, 'reference'), onHover: setHovered } }));
  const edges = graph.edges.map((edge) => ({ ...edge, type: 'straight', className: !focus || text ? '' : edge.source === focus ? 'edge-uses' : edge.target === focus ? 'edge-used-by' : 'edge-dim' }));
  const module = opened && project.modules.find((item) => graph.nodes.find((node) => node.key === opened)?.path === item.path);
  return <div className="graph-canvas" ref={box}>
    <label className="graph-search"><Search size={16} /><input aria-label="搜索模块" placeholder="搜索功能、文件或接口…" value={query} onChange={(event) => setQuery(event.target.value)} />{text && <><span>{graph.nodes.filter(matches).length}</span><button className="icon" aria-label="清除搜索" onClick={() => setQuery('')}><X size={14} /></button></>}</label>
    {claude && (task === 'describe' ? <button className="describe" onClick={onCancel}><i className="spinner" />正在归类 · 取消</button> : !project.insights?.groups.length && <button className="describe" disabled={!!task} title="由 Claude Code 按功能归类并命名。发送文件路径、接口签名和注释摘要，不发送源代码正文" onClick={onDescribe}><Sparkles size={15} />智能归类</button>)}
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} onNodeClick={(_, node) => setOpened(node.id === opened ? null : node.id)} onPaneClick={() => setOpened(null)} fitView fitViewOptions={{ padding: 0.08, maxZoom: 1 }} minZoom={0.2} maxZoom={1.8} deleteKeyCode={null} proOptions={{ hideAttribution: true }}>
      <Background color="#dcdde6" gap={24} size={1.2} /><Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
    <div className="graph-legend">{focus && !text ? <><span className="uses">它依赖的</span><span className="used-by">使用它的</span></> : <span>上方是入口，下方是基础模块</span>}</div>
    {opened && byKey.has(opened) && <Details document={byKey.get(opened)} module={module} relation={selected.get(opened)} onClose={() => setOpened(null)} onAdd={(relation) => onAdd(opened, relation)} onOpen={(path) => { const node = graph.nodes.find((item) => item.path === path); if (node) setOpened(node.key); }} />}
  </div>;
}

export function KnowledgeGraph(props) { return <ReactFlowProvider><Graph {...props} /></ReactFlowProvider>; }
