import React, { useEffect, useState } from 'react';
import { FolderOpen, ScanSearch, Sparkles } from 'lucide-react';
import { serviceStatus } from './local-service.js';

export function ProjectConnect({ source, goal }) {
  const { project, scanning, error, progress, pick, scanPath, scanWithClaude, cancel } = source;
  const [service, setService] = useState(null);
  const [path, setPath] = useState(project?.root ?? '');
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => { let active = true; serviceStatus().then((value) => { if (active) setService(value); }); return () => { active = false; }; }, []);
  useEffect(() => {
    if (!progress) { setElapsed(0); return; }
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - progress.startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [progress?.startedAt]);
  const blocked = scanning || !path.trim();
  return <div className="connect">
    {service && <form onSubmit={(event) => { event.preventDefault(); if (!blocked) scanPath(path); }}>
      <label className="field"><span>项目路径</span><input aria-label="项目路径" value={path} disabled={scanning} placeholder="例如：M:\my-project" onChange={(event) => setPath(event.target.value)} /></label>
      <div className="connect-actions"><button className="btn primary" type="submit" disabled={blocked}><ScanSearch size={17} />快速扫描</button>{service.claude && <button className="btn" type="button" disabled={blocked} onClick={() => scanWithClaude(path, goal)}><Sparkles size={17} />Claude Code 深入分析</button>}</div>
    </form>}
    <button className={service ? 'link' : 'btn primary'} disabled={scanning} onClick={pick}><FolderOpen size={17} />{service ? '或选择本地文件夹' : '选择本地文件夹'}</button>
    {progress && <div className="progress" role="status"><i /><div><strong>Claude Code 正在阅读代码 · {elapsed} 秒</strong><span>{progress.target || '正在准备…'}</span></div><button className="btn small" onClick={cancel}>取消</button></div>}
    {error && <p role="alert" className="alert">{error}</p>}
    <p className="hint">快速扫描在本地完成，代码不会上传。{service?.claude ? `深入分析会把代码发送给模型服务并消耗你的账户额度，单次上限 $${service.budget}；先写下需求，灵感会更贴合业务。` : service ? '安装并登录 Claude Code CLI 后，可以使用深入分析。' : ''}</p>
  </div>;
}
