import React from 'react';
import { BookOpen, Sparkles, Plus, X, ArrowUpRight, Check } from 'lucide-react';
import { getRecommendations, recommendationPlacement } from './recommendations.js';

export function DocumentSource({ document }) {
  return <div className="document-source"><span><BookOpen size={13} />{document.project} · {document.section}</span><p>项目内置文档 · 可编辑副本</p><div>{document.references.map((path) => <code key={path}>{path}</code>)}</div></div>;
}

export function SuggestionPanel({ workspace, dismissed, onDismiss, onRestore, onIntent, onPreview, onAccept }) {
  const recommendations = getRecommendations(workspace);
  const visible = recommendations.filter((item) => !dismissed.includes(item.key));
  return <section className="suggestion-panel" aria-label="模块建议面板">
    <div className="suggestion-heading"><span><Sparkles size={20} /></span><div><h2>下一步，加点什么？</h2><p>根据当前任务和已有模块推荐</p></div></div>
    <label className="field-label intent-field">这次想完成什么？<textarea aria-label="建议任务描述" rows="3" value={workspace.intent ?? ''} onChange={(event) => onIntent(event.target.value)} placeholder="例如：完善 Prompt Studio 的手机交互，并检查导出流程" /></label>
    <div className="suggestion-meta"><span>本地规则建议</span><span>{visible.length} 个可用建议</span></div>
    {visible.map((item) => <article className={`recommendation-card ${item.template.kind}`} key={item.key} data-recommendation={item.key}>
      <div className="recommendation-title"><span>{item.template.document ? <BookOpen size={15} /> : <Sparkles size={15} />}</span><h3>{item.template.title}</h3><button className="icon-button" aria-label={`暂不采纳${item.template.title}`} onClick={() => onDismiss(item.key)}><X size={13} /></button></div>
      <p>{item.reason}</p><div className="placement-label"><ArrowUpRight size={12} />{recommendationPlacement(workspace, item.key)}</div>
      <div className="recommendation-actions"><button onClick={() => onPreview(item.template)} aria-label={`查看建议${item.template.title}`}>查看内容</button><button className="accept-suggestion" onClick={() => onAccept(item.key)} aria-label={`采纳${item.template.title}`}><Plus size={13} />加入流程</button></div>
    </article>)}
    {!visible.length && <div className="suggestion-empty"><Check size={26} /><h3>{recommendations.length ? '建议已暂时隐藏' : '当前没有补充建议'}</h3><p>可以继续编辑任务描述或流程内容，建议会随之更新。</p></div>}
    {dismissed.length > 0 && <button className="restore-suggestions" onClick={onRestore}>恢复已隐藏的建议</button>}
    <p className="suggestion-note">采纳后会加入可编辑模块并完成连接。支持撤销。建议依据任务关键词和模块类型生成。</p>
  </section>;
}
