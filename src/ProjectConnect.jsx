import React, { useState } from 'react';
import { FolderOpen, ScanSearch } from 'lucide-react';

export function ProjectConnect({ source, service }) {
  const { project, scanning, error, pick, scanPath } = source;
  const [path, setPath] = useState(project?.root ?? '');
  const blocked = scanning || !path.trim();
  return <div className="connect">
    {service && <form onSubmit={(event) => { event.preventDefault(); if (!blocked) scanPath(path); }}>
      <label className="field"><span>项目路径</span><input aria-label="项目路径" value={path} disabled={scanning} placeholder="例如：M:\my-project" onChange={(event) => setPath(event.target.value)} /></label>
      <div className="connect-actions"><button className="btn primary" type="submit" disabled={blocked}><ScanSearch size={17} />快速扫描</button></div>
    </form>}
    <button className={service ? 'link' : 'btn primary'} disabled={scanning} onClick={pick}><FolderOpen size={17} />{service ? '或选择本地文件夹' : '选择本地文件夹'}</button>
    {error && <p role="alert" className="alert">{error}</p>}
    <p className="hint">在本地读取项目结构，代码不会上传。</p>
  </div>;
}
