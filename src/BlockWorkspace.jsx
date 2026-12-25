import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUp, ArrowDown, Plus, Sparkles, Check, Trash2, Braces, Copy, FileText } from 'lucide-react';
import { entriesFor, entryTemplates, entrySuggestions, withEntries } from './entries.js';
import { compile, variableNames, resolveValues } from './model.js';
import { DocumentSource } from './KnowledgePanel.jsx';

export function BlockWorkspace({ node, workspace, onData, onValue, onBack, onSelectNode, onUndo, onRedo, canUndo, canRedo }) {
  const entries = entriesFor(node);
  const [activeId, setActiveId] = useState(entries[0]?.id);
  const [mobilePanel, setMobilePanel] = useState('editor');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const active = entries.find((entry) => entry.id === activeId) ?? entries[0];
  const suggestions = entrySuggestions(node);
  const variables = variableNames([node]);
  const values = resolveValues(workspace, variables);
  const blockWorkspace = { ...workspace, values, name: node.data.title || '未命名模块', nodes: [node], edges: [] };
  let preview = '';
  let previewError = '';
  try { preview = compile(blockWorkspace); } catch (error) { previewError = error.message; }
  useEffect(() => { setActiveId(entriesFor(node)[0]?.id); setCopied(false); }, [node.id]);
  useEffect(() => { setCopied(false); setCopyError(''); }, [preview]);
  async function copyPreview() {
    try { await navigator.clipboard.writeText(preview); setCopied(true); setCopyError(''); }
    catch { setCopied(false); setCopyError('复制失败，浏览器未允许访问剪贴板。请选中上方内容手动复制。'); }
  }
  const changeEntries = (next, group) => onData(withEntries(node.data, next), group);
  function changeActive(patch) { changeEntries(entries.map((entry) => entry.id === active.id ? { ...entry, ...patch } : entry), `entry:${active.id}:${Object.keys(patch)[0]}`); }
  function addEntry(template) {
    const entry = { id: crypto.randomUUID(), title: template?.title ?? '新词条', content: template?.content ?? '', enabled: true, ...(template ? { templateKey: template.key } : {}) };
    changeEntries([...entries, entry]); setActiveId(entry.id); setMobilePanel('editor');
  }
  function moveEntry(direction) {
    const index = entries.findIndex((entry) => entry.id === active.id);
    const next = [...entries];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    changeEntries(next);
  }
  return <section className="block-workspace" aria-label="单块编辑">
    <div className="block-navigation"><button onClick={onBack}><ArrowLeft size={15} />返回流程</button><span className="mode-label">单块编辑</span><select aria-label="切换当前模块" value={node.id} onChange={(event) => onSelectNode(event.target.value)}>{workspace.nodes.map((item) => <option key={item.id} value={item.id}>{item.data.title || '未命名模块'}</option>)}</select><span className="block-count">{workspace.nodes.length} 个模块</span><div className="block-history"><button disabled={!canUndo} onClick={onUndo}>撤销</button><button disabled={!canRedo} onClick={onRedo}>重做</button></div></div>
    <div className="block-mobile-tabs">{[['entries', '内容词条'], ['editor', '编辑内容'], ['assist', '建议与预览']].map(([key, title]) => <button key={key} aria-pressed={mobilePanel === key} onClick={() => setMobilePanel(key)}>{title}</button>)}</div>
    <div className="block-columns">
      <aside className={`entry-sidebar ${mobilePanel === 'entries' ? 'mobile-active' : ''}`} aria-label="当前模块词条">
        <div className="entry-panel-title"><h2>内容词条</h2><span>{entries.filter((entry) => entry.enabled).length} / {entries.length} 启用</span></div><p className="entry-help">勾选决定本次 Prompt 包含的内容。</p>
        <div className="entry-list">{entries.map((entry, index) => <div className={`entry-row ${active?.id === entry.id ? 'active' : ''} ${entry.enabled ? '' : 'disabled-entry'}`} key={entry.id}><input type="checkbox" aria-label={`启用词条${entry.title}`} checked={entry.enabled} onChange={(event) => changeEntries(entries.map((item) => item.id === entry.id ? { ...item, enabled: event.target.checked } : item))} /><button onClick={() => { setActiveId(entry.id); setMobilePanel('editor'); }} aria-label={`编辑词条${entry.title}`}><span>{String(index + 1).padStart(2, '0')}</span><strong>{entry.title || '未命名词条'}</strong><small>{entry.enabled ? `${entry.content.length} 字符` : '已停用'}</small></button></div>)}</div>
        <button className="button custom-module" onClick={() => addEntry()}><Plus size={14} />添加空白词条</button>
        <div className="entry-preset-list"><h3>常用词条</h3>{entryTemplates.map((template) => <button key={template.key} disabled={entries.some((entry) => entry.templateKey === template.key)} onClick={() => addEntry(template)}><Plus size={12} />{template.title}</button>)}</div>
      </aside>
      <main className={`entry-editor ${mobilePanel === 'editor' ? 'mobile-active' : ''}`}>
        <div className="entry-editor-heading"><div><span>CURRENT PROMPT</span><h1>{node.data.title || '未命名模块'}</h1></div><span className="entry-autosave"><Check size={12} />自动保存</span></div>
        <label className="field-label">当前模块名称<input value={node.data.title} onChange={(event) => onData({ ...node.data, title: event.target.value }, 'block-title')} /></label>
        {active ? <div className="entry-edit-card"><div className="entry-edit-toolbar"><span><FileText size={14} />词条编辑</span><div><button className="icon-button" aria-label="词条上移" disabled={entries[0].id === active.id} onClick={() => moveEntry(-1)}><ArrowUp size={14} /></button><button className="icon-button" aria-label="词条下移" disabled={entries.at(-1).id === active.id} onClick={() => moveEntry(1)}><ArrowDown size={14} /></button><button className="icon-button" aria-label="删除当前词条" onClick={() => changeEntries(entries.filter((entry) => entry.id !== active.id))}><Trash2 size={14} /></button></div></div><label className="field-label">词条名称<input value={active.title} onChange={(event) => changeActive({ title: event.target.value })} /></label><label className="field-label">词条内容<textarea aria-label="词条内容" value={active.content} onChange={(event) => changeActive({ content: event.target.value })} placeholder="写下这一项具体的提示词内容…" /></label><div className="entry-edit-footer"><span>{active.content.length} 字符 · {active.enabled ? '参与导出' : '已停用，内容保留'}</span><code>{'{{variable_name}}'}</code></div></div> : <div className="entry-empty"><FileText size={30} /><h3>添加一个词条开始编辑</h3><button className="button primary" onClick={() => addEntry()}><Plus size={14} />添加空白词条</button></div>}
        {variables.length > 0 && <section className="entry-variables"><h3><Braces size={14} />当前模块变量</h3>{variables.map((key) => <label className="field-label" key={key}><code>{key}</code><input aria-label={`词条变量${key}`} value={values[key]} onChange={(event) => onValue(key, event.target.value)} /></label>)}</section>}
        <details className="entry-details"><summary>使用说明与来源</summary><label className="field-label">当前模块使用说明<textarea value={node.data.usage} onChange={(event) => onData({ ...node.data, usage: event.target.value }, 'block-usage')} /></label>{node.data.kind === 'resource' && <label className="field-label">当前模块资源地址<input value={node.data.source} onChange={(event) => onData({ ...node.data, source: event.target.value }, 'block-source')} /></label>}{node.data.document && <DocumentSource document={node.data.document} />}</details>
      </main>
      <aside className={`entry-assist ${mobilePanel === 'assist' ? 'mobile-active' : ''}`} aria-label="当前模块建议">
        <div className="entry-panel-title"><h2><Sparkles size={16} />词条建议</h2><span>本地规则</span></div><p className="entry-help">根据当前模块的类型与启用内容补充。</p>
        <div className="entry-suggestions">{suggestions.map((template) => <article key={template.key}><h3>{template.title}</h3><p>{template.reason}</p><details><summary>查看建议内容</summary><p>{template.content}</p></details><button onClick={() => addEntry(template)} aria-label={`采纳词条建议${template.title}`}><Plus size={12} />加入当前模块</button></article>)}{!suggestions.length && <p className="entry-help">当前没有补充建议，可从左侧添加自定义词条。</p>}</div>
        <div className="entry-panel-title preview-title"><h2>当前 Prompt</h2><span>{node.data.content.length} 字符</span></div>{previewError ? <p className="error-box">{previewError}</p> : <pre className="entry-preview">{preview}</pre>}<button className="button secondary full-width" disabled={!!previewError} onClick={copyPreview}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '已复制当前 Prompt' : '复制当前 Prompt'}</button>{copyError && <p role="alert" className="error-box">{copyError}</p>}
      </aside>
    </div>
  </section>;
}
