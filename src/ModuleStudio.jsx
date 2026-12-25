import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FolderSearch, Lightbulb, Sparkles, X } from 'lucide-react';
import { agents, briefOf, buildMetaPrompt, nodeKey, promptStyles, relations } from './meta-prompt.js';
import { getInspirations, relatedModules } from './inspirations.js';
import { moduleKey } from './project-scan.js';
import { serviceStatus } from './local-service.js';

export function ProjectScanButton({ project, scanning, onScan }) {
  return <button className="button secondary" disabled={scanning} onClick={onScan}><FolderSearch size={14} />{scanning ? '正在分析…' : project ? '重新扫描项目' : '扫描本地项目'}</button>;
}

export function ModuleStudio({ workspace, project, documents, scanning, scanError, progress, onScan, onScanPath, onClaude, onCancel, onBrief, onAddDocuments, onRemoveNode, onApplyIdea, onDownload }) {
  const [service, setService] = useState(null);
  const [path, setPath] = useState(project?.root ?? '');
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => { let active = true; serviceStatus().then((value) => { if (active) setService(value); }); return () => { active = false; }; }, []);
  useEffect(() => {
    if (!progress) { setElapsed(0); return; }
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - progress.startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [progress?.startedAt]);
  const [copyState, setCopyState] = useState({ text: '', error: false });
  const brief = briefOf(workspace);
  const nodes = workspace.nodes.filter((node) => node.data.document);
  const others = workspace.nodes.length - nodes.length;
  const keys = nodes.map(nodeKey);
  const ideas = project ? getInspirations(project, keys) : [];
  const available = documents.filter((item) => !keys.includes(item.key));
  const related = project ? relatedModules(brief.goal, project.modules).filter((module) => !keys.includes(moduleKey(module.path))) : [];
  let output = '';
  let outputError = '';
  try { output = buildMetaPrompt(workspace); } catch (error) { outputError = error.message; }
  const copied = !!output && copyState.text === output;
  async function copy() {
    try { await navigator.clipboard.writeText(output); setCopyState({ text: output, error: false }); }
    catch { setCopyState({ text: '', error: true }); }
  }
  const field = (key, label, placeholder, rows) => <label className="field-label">{label}{rows ? <textarea aria-label={label} rows={rows} value={brief[key]} placeholder={placeholder} onChange={(event) => onBrief({ [key]: event.target.value })} /> : <input aria-label={label} value={brief[key]} placeholder={placeholder} onChange={(event) => onBrief({ [key]: event.target.value })} />}</label>;

  return <div className="studio-columns">
    <div className="studio-form">
      <section><h3>1. 项目</h3><div className="studio-project"><span>{project ? <><strong>{project.name}</strong>{project.moduleCount} 个模块 · {project.fileCount} 个文件</> : '扫描项目后，可以引用真实的模块、接口与依赖关系。'}</span><ProjectScanButton project={project} scanning={scanning} onScan={onScan} /></div><p className="field-hint">扫描在本地完成，代码不会上传。</p>
        {service && <div className="studio-claude"><label className="field-label">项目路径<input aria-label="项目路径" value={path} disabled={scanning} placeholder="例如：M:\\my-project" onChange={(event) => setPath(event.target.value)} /></label>
          <div className="studio-actions"><button className="button secondary" disabled={scanning || !path.trim()} onClick={() => onScanPath(path)}>按路径扫描</button>{service.claude && <button className="button primary" disabled={scanning || !path.trim()} onClick={() => onClaude(path, brief.goal)}><Sparkles size={14} />用 Claude Code 深入分析</button>}</div>
          <p className="field-hint">{service.claude ? `Claude Code 会以只读方式阅读该目录，代码内容将发送给模型服务，并消耗你的账户额度（单次上限 $${service.budget}）。先填写第 3 步的需求，灵感会更贴合业务。` : '没有找到 Claude Code CLI。安装并登录后可以生成更深入的文档和灵感。'}</p></div>}
        {progress && <div className="studio-project" role="status"><span><strong>Claude Code 正在分析 · {elapsed} 秒 · 已读取 {progress.count} 次</strong>{progress.target || '正在准备…'}</span><button className="button quiet" onClick={onCancel}>取消</button></div>}
        {!progress && project?.insights && <p className="field-hint">当前文档和灵感包含 Claude Code 的分析{project.insights.cost !== null ? `，费用约 $${project.insights.cost.toFixed(2)}` : ''}。</p>}{scanError && <p role="alert" className="error-box">{scanError}</p>}</section>

      <section><h3>2. 相关模块</h3>
        {nodes.map((node) => <div className="studio-module" key={node.id}><span title={node.data.title}>{node.data.title}</span><select aria-label={`${node.data.title}的关系`} value={Object.hasOwn(brief.relations, nodeKey(node)) ? brief.relations[nodeKey(node)] : 'reference'} onChange={(event) => onBrief({ relations: { ...brief.relations, [nodeKey(node)]: event.target.value } })}>{Object.entries(relations).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button className="icon-button" aria-label={`移出${node.data.title}`} onClick={() => onRemoveNode(node.id)}><X size={13} /></button></div>)}
        {!nodes.length && <p className="field-hint">从这里选择，或关闭窗口后将「项目文档」拖入画布。</p>}
        {available.length > 0 && <label className="field-label"><select aria-label="添加相关模块" value="" onChange={(event) => onAddDocuments([event.target.value])}><option value="">添加相关模块…</option>{available.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</select></label>}
      </section>

      {related.length > 0 && <div className="studio-related" role="group" aria-label="可能相关的模块"><span>需求中提到：</span>{related.map((module) => <button key={module.path} aria-label={`加入相关模块${module.path}`} onClick={() => onAddDocuments([moduleKey(module.path)])}>+ {module.path}</button>)}</div>}

      {ideas.length > 0 && <section aria-label="模块灵感"><h3><Lightbulb size={14} />灵感</h3><p className="field-hint">{project.insights?.ideas.length ? `由 Claude Code 阅读代码后提出${project.insights.goal ? '，已结合分析时填写的需求' : ''}。` : '来自项目记录的限制、已有扩展点和你选中的模块。'}采用后会补充到需求中，不覆盖已填写的内容。</p>{ideas.map((idea) => <article className="studio-idea" key={idea.id}><div><strong>{idea.title}</strong><p>{idea.reason}</p>{idea.evidence && <p className="studio-evidence">依据：{idea.evidence.join('、')}</p>}</div><button className="button quiet" disabled={brief.goal.includes(idea.patch.goal)} aria-label={`采用灵感${idea.title}`} onClick={() => onApplyIdea(idea)}>{brief.goal.includes(idea.patch.goal) ? '已采用' : '采用'}</button></article>)}</section>}

      <section><h3>3. 需求</h3>
        {field('goal', '新模块要完成什么？（必填）', '例如：为订阅业务增加计费中间模块，根据用量计算账单并交给支付模块', 4)}
        {field('name', '模块名称或位置', '例如：src/billing')}
        {field('inputs', '输入', '数据来源与格式，不确定可以留空', 2)}
        {field('outputs', '输出', '结果格式与使用方，不确定可以留空', 2)}
        {field('constraints', '其他约束', '每行一条，例如：不增加新的依赖', 2)}
      </section>

      <section><h3>4. 风格</h3>
        <div className="studio-styles" role="group" aria-label="Prompt 风格">{Object.entries(promptStyles).map(([key, style]) => <button key={key} aria-pressed={brief.style === key} onClick={() => onBrief({ style: key })}><strong>{style.label}</strong><span>{style.description}</span></button>)}</div>
        <label className="field-label">目标工具<select aria-label="目标工具" value={brief.agent} onChange={(event) => onBrief({ agent: event.target.value })}>{Object.entries(agents).map(([key, agent]) => <option key={key} value={key}>{agent.label}</option>)}</select></label>
        {field('styleNotes', '补充风格要求', '例如：函数式写法，注释使用中文，回答简短')}
        {others > 0 && <label className="studio-check"><input type="checkbox" checked={brief.includeOthers} onChange={(event) => onBrief({ includeOthers: event.target.checked })} />同时包含画布中的其他 {others} 个模块</label>}
      </section>
    </div>
    <div className="studio-output"><h3>元提示词</h3>{outputError ? <p className="error-box">{outputError}</p> : <pre aria-label="元提示词预览">{output}</pre>}
      <div className="studio-actions"><span>{output.length.toLocaleString()} 字符</span><button className="button secondary" disabled={!output} onClick={() => onDownload(output)}><Download size={14} />下载</button><button className="button primary" disabled={!output} onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '已复制' : '复制元提示词'}</button></div>
      {copyState.error && <p role="alert" className="error-box">复制失败，浏览器未允许访问剪贴板。请改用下载。</p>}
    </div>
  </div>;
}
