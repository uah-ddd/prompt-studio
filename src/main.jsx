import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';

// 两个界面的样式互不兼容，因此按地址只加载其中一个，切换时重新载入页面。
const View = new URLSearchParams(location.search).get('view') === 'flow' ? lazy(() => import('./FlowEditor.jsx')) : lazy(() => import('./Studio.jsx'));

createRoot(document.getElementById('root')).render(<Suspense fallback={null}><View /></Suspense>);
