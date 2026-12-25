import React, { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, BookOpen, Check, ChevronDown, Copy, Download, GripVertical, Lightbulb, PencilLine, Plus, Sparkles, X } from 'lucide-react';
import { agents, briefOf, buildMetaPrompt, nodeKey, promptStyles } from './meta-prompt.js';
import { getInspirations, relatedModules } from './inspirations.js';
import { moduleKey } from './project-scan.js';
import { itemsOf, relationOf } from './prompt-items.js';
import { estimateTokens, tokenLabel } from './tokens.js';
import { dragType, shortRelations } from './KnowledgeGraph.jsx';

const slots = [
  ['upstream', ArrowDownToLine, '为新模块提供输入'], ['downstream', ArrowUpFromLine, '使用新模块的结果'],
  ['modify', PencilLine, '开发时允许改动'], ['reference', BookOpen, '帮助 AI 理解项目'],
];

function Slot({ relation, icon: Icon, hint, items, dragging, onDrop, onRemove, onDrag }) {
  const [over, setOver] = useState(false);
  return <section className={`slot rel-${relation} ${dragging ? 'ready' : ''} ${over ? 'over' : ''}`} aria-label={`${shortRelations[relation]}投放区`}
    onDragOver={(event) => { if (!event.dataTransfer.types.includes(dragType)) return; event.preventDefault(); event.stopPropagation(); setOver(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false); }}
    onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setOver(false); onDrop(event.dataTransfer.getData(dragType), relation); }}>
    <header><Icon size={15} /><strong>{shortRelations[relation]}</strong><span>{hint}</span></header>
    <div className="slot-items">{items.map((node) => <div className="chip" key={node.id} draggable title={node.data.title} onDragStart={(event) => { event.dataTransfer.setData(dragType, nodeKey(node)); event.dataTransfer.effectAllowed = 'copyMove'; onDrag(true); }} onDragEnd={() => onDrag(false)}><GripVertical size={13} /><span>{node.data.title}</span><button aria-label={`移出${node.data.title}`} onClick={() => onRemove(node.id)}><X size={13} /></button></div>)}{!items.length && <p>{dragging ? '松开即可加入' : '拖入模块'}</p>}</div>
  </section>;
}

export function PromptWorkspace({ workspace, project, claude, task, onSelect, onCancel, onAddAll, dragging, onDrag, onAdd, onRemove, onIdea, onBrief, onDownload }) {
  const [tab, setTab] = useState('compose');
  const [picks, setPicks] = useState(null);
  const [allIdeas, setAllIdeas] = useState(false);
  const [copyState, setCopyState] = useState({ text: '', error: false });
  const brief = briefOf(workspace);
  const items = itemsOf(workspace);
  const suggested = picks && picks.project === project && picks.goal === brief.goal ? picks.modules.filter((module) => !items.some((node) => nodeKey(node) === moduleKey(module.path))) : null;
  async function recommend() { const goal = brief.goal; const modules = await onSelect(goal); if (modules) setPicks({ project, goal, modules }); }
  const others = workspace.nodes.length - items.length;
  const keys = items.map(nodeKey);
  const ideas = project ? getInspirations(project, keys) : [];
  const related = project ? relatedModules(brief.goal, project.modules).filter((module) => !keys.includes(moduleKey(module.path))) : [];
  let output = '';
  let outputError = '';
  try { output = buildMetaPrompt(workspace); } catch (error) { outputError = error.message; }
  const copied = !!output && copyState.text === output;
  async function copy() {
    try { await navigator.clipboard.writeText(output); setCopyState({ text: output, error: false }); }
    catch { setCopyState({ text: '', error: true }); }
  }
  const field = (key, label, placeholder, rows) => <label className="field"><span>{label}</span>{rows ? <textarea aria-label={label} rows={rows} value={brief[key]} placeholder={placeholder} onChange={(event) => onBrief({ [key]: event.target.value })} /> : <input aria-label={label} value={brief[key]} placeholder={placeholder} onChange={(event) => onBrief({ [key]: event.target.value })} />}</label>;

  return <div className="composer" onDragOver={(event) => { if (event.dataTransfer.types.includes(dragType)) event.preventDefault(); }} onDrop={(event) => { const key = event.dataTransfer.getData(dragType); if (key) { event.preventDefault(); onAdd(key, keys.includes(key) ? relationOf(workspace, key) : 'reference'); } }}>
    <div className="composer-head"><h2>提示词工作区</h2><div className="tabs" role="tablist"><button role="tab" aria-selected={tab === 'compose'} onClick={() => setTab('compose')}>编排</button><button role="tab" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}>预览</button></div></div>
    <div className="composer-body">
      {tab === 'preview' ? (outputError ? <div className="blank"><h3>还差一步</h3><p>{outputError}</p><button className="btn" onClick={() => setTab('compose')}>去填写需求</button></div> : <pre className="preview" aria-label="元提示词预览">{output}</pre>) : <>
        <label className="goal"><span>你想开发什么？</span><textarea aria-label="开发目标" rows={3} value={brief.goal} placeholder="例如：为订阅业务增加计费中间模块，根据用量计算账单并交给支付模块" onChange={(event) => onBrief({ goal: event.target.value })} /></label>
        {claude && project && brief.goal.trim() && !suggested && <div className="recommend">{task === 'select' ? <button className="btn small" onClick={onCancel}><i className="spinner" />正在挑选模块 · 取消</button> : <button className="btn small" disabled={!!task} title="发送需求、模块路径、接口签名和说明，不发送源代码正文" onClick={recommend}><Sparkles size={15} />推荐相关模块</button>}</div>}
        {suggested && <section className="picks" aria-label="推荐模块"><h3><Sparkles size={16} />推荐模块{suggested.length > 0 && <button className="link" onClick={() => onAddAll(Object.fromEntries(suggested.map((module) => [moduleKey(module.path), module.relation])))}>全部加入</button>}</h3>{suggested.map((module) => <article key={module.path}><span className={`pill rel-${module.relation}`}>{shortRelations[module.relation]}</span><div><strong>{module.path}</strong><p>{module.reason}</p></div><button className="icon" aria-label={`加入推荐模块${module.path}`} onClick={() => onAdd(moduleKey(module.path), module.relation)}><Plus size={16} /></button></article>)}{!suggested.length && <p className="hint">{picks.modules.length ? '推荐的模块都已加入。' : '没有找到直接相关的模块，可以从图谱中选择。'}</p>}</section>}
        {!suggested && related.length > 0 && <div className="related" role="group" aria-label="可能相关的模块"><span>需求中提到</span>{related.map((module) => <button key={module.path} aria-label={`加入相关模块${module.path}`} onClick={() => onAdd(moduleKey(module.path), 'reference')}>+ {module.path}</button>)}</div>}

        <section><h3>项目上下文<span>从左侧图谱拖入，决定哪些内容写进提示词</span></h3><div className="slots">{slots.map(([relation, icon, hint]) => <Slot key={relation} relation={relation} icon={icon} hint={hint} items={items.filter((node) => relationOf(workspace, nodeKey(node)) === relation)} dragging={dragging} onDrop={onAdd} onRemove={onRemove} onDrag={onDrag} />)}</div></section>

        {ideas.length > 0 && <section className="ideas" aria-label="开发灵感"><h3><Lightbulb size={16} />灵感<span>来自项目文档与扩展点</span></h3>{(allIdeas ? ideas : ideas.slice(0, 2)).map((idea) => { const used = brief.goal.includes(idea.patch.goal); return <article key={idea.id}><div><strong>{idea.title}</strong><p className={allIdeas ? '' : 'clamp'}>{idea.reason}</p></div><button className="btn small" disabled={used} aria-label={`采用灵感${idea.title}`} onClick={() => onIdea(idea)}>{used ? '已采用' : '采用'}</button></article>; })}{ideas.length > 2 && <button className="link" onClick={() => setAllIdeas(!allIdeas)}>{allIdeas ? '收起' : `查看全部 ${ideas.length} 条`}</button>}</section>}

        <section><h3>工作方式</h3><div className="styles" role="group" aria-label="提示词风格">{Object.entries(promptStyles).map(([key, style]) => <button key={key} aria-pressed={brief.style === key} onClick={() => onBrief({ style: key })}>{style.label}</button>)}</div><p className="hint">{promptStyles[brief.style].description}</p></section>

        <details className="more"><summary><ChevronDown size={16} />补充细节<span>名称、输入输出、约束与表达风格</span></summary><div>{field('name', '模块名称或位置', '例如：src/billing')}{field('inputs', '输入', '数据来源与格式，不确定可以留空', 2)}{field('outputs', '输出', '结果格式与使用方，不确定可以留空', 2)}{field('constraints', '其他约束', '每行一条，例如：不增加新的依赖', 2)}{field('styleNotes', '补充风格要求', '例如：函数式写法，注释使用中文')}{others > 0 && <label className="check"><input type="checkbox" checked={brief.includeOthers} onChange={(event) => onBrief({ includeOthers: event.target.checked })} />包含流程编辑器中的其他 {others} 个模块</label>}</div></details>
      </>}
    </div>
    {copyState.error && <p role="alert" className="alert">复制失败，浏览器未允许访问剪贴板。请改用下载。</p>}
    <footer className="composer-foot"><label>用于<select aria-label="目标工具" value={brief.agent} onChange={(event) => onBrief({ agent: event.target.value })}>{Object.entries(agents).map(([key, agent]) => <option key={key} value={key}>{agent.label}</option>)}</select></label><span className="count">{output ? tokenLabel(estimateTokens(output)) : '填写需求后生成'}</span><button className="btn icon-only" aria-label="下载提示词" title="下载提示词" disabled={!output} onClick={() => onDownload(output)}><Download size={17} /></button><button className="btn primary" disabled={!output} onClick={copy}>{copied ? <Check size={17} /> : <Copy size={17} />}{copied ? '已复制' : '复制提示词'}</button></footer>
  </div>;
}
