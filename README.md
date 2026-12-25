<div align="center">

# Prompt Studio

**让 AI 编程助手先读懂你的项目，再开始写代码。**

扫描本地项目 → 生成知识图谱 → 拖入提示词工作区 → 输出可直接交给 Claude Code / Codex 的开发提示词

*Turn a local codebase into a clear, evidence-based brief for AI coding agents.*

![React](https://img.shields.io/badge/React-19-7362dc) ![React Flow](https://img.shields.io/badge/React_Flow-12-7362dc) ![Vite](https://img.shields.io/badge/Vite-7-7362dc) ![Zod](https://img.shields.io/badge/Zod-4-7362dc) ![Playwright](https://img.shields.io/badge/Playwright-tested-3e9b81)

</div>

![左侧是项目知识图谱，右侧是提示词工作区](docs/images/studio.png)

## 为什么做这个

给业务新增一个中间模块时，难的往往不是写代码，而是说清楚：**它接谁的数据、交给谁用、哪些规则不能破坏。** 这些信息散落在代码里，每次让 AI 助手开发都要重新解释一遍。

Prompt Studio 把这段准备工作变成可视化流程：从真实代码中选出相关模块和上下文，再整理成一份结构完整的开发任务书。

## 核心体验

| | |
| --- | --- |
| **看清项目** | 把零散的文件归并为几个功能模块，一张图看清项目由哪些部分组成 |
| **快速选中** | 写下需求，自动推荐相关功能模块及其关系，也可以直接从图谱拖入 |
| **精准上下文** | 选中一个功能模块，就带上它的整组文件与接口，并按上游、下游、需要修改、参考区分详略 |
| **随时可用** | 5 种工作风格，适配 Claude Code、Codex 等工具，一键复制 |

![查看模块详情与依赖，同时预览生成的提示词](docs/images/preview.png)

## 把 token 用在相关的地方

AI 编程助手常常要翻阅大量无关文件才能找到重点。Prompt Studio 先帮你选好范围，再给出刚好够用的上下文：

- **以功能为单位。** 不必在几十个文件里挑选，按功能一次选齐
- **只保留结构。** 提取接口签名、说明和依赖，不搬运源代码正文
- **常用接口优先。** 按被其他模块使用的次数排序，篇幅留给最重要的部分
- **按关系分配篇幅。** 需要修改的模块给出接口签名，仅供参考的模块只保留说明和文件清单
- **用量一目了然。** 模块详情和提示词都显示 token 估算

这些做法借鉴了 [Aider 的 repository map](https://aider.chat/docs/repomap.html) 和 [Repomix](https://github.com/yamadashy/repomix) 的代码压缩与 token 统计。

用 Prompt Studio 分析自身：28 个文件级单元归并为 7 个功能模块，用时约 25 秒，Claude Code 报告的费用约 0.003 美元。

## 技术亮点

**静态分析与大模型分工。** 模块、接口和依赖由确定性的扫描得出；大模型只做擅长的事：按功能归类、写说明、挑选相关模块。返回结果经过 Zod 结构校验，并与真实模块清单核对。

**轻量接入本机 Claude Code。** 只发送模块路径、接口签名和注释摘要，不启用任何工具，支持取消、超时和单次费用上限。本地接口校验 Host、Origin 和请求类型，仅响应本页面。

**跨语言分析。** 支持 JavaScript/TypeScript、Python、Go、Java 和 Kotlin 的项目内依赖，并结合目录、命名和依赖关系在本地自动归组。

**可靠的编辑体验。** 自动保存、撤销与重做、数据备份恢复，适配桌面和手机。45 项单元与接口测试，6 组真实 Chrome 端到端测试。

```mermaid
flowchart LR
    A[本地项目] --> B[静态扫描<br/>模块 · 接口 · 依赖]
    B --> D[知识图谱]
    B -- 结构摘要 --> C[Claude Code<br/>功能归类 · 推荐]
    C --> D
    D -->|拖拽或推荐| F[提示词工作区]
    G[业务需求 + 风格] --> F
    F --> I[Claude Code / Codex]
```

## 快速开始

需要 Node.js 20.19+ 或 22.12+。

```sh
git clone https://github.com/uah-ddd/prompt-studio.git
cd prompt-studio
npm install
npm run dev -- --port 5174
```

打开终端显示的地址，填写项目路径即可开始，扫描在本地完成。安装并登录 [Claude Code](https://claude.com/claude-code) 后，可以使用智能归类和模块推荐。

```sh
npm test               # 单元与接口测试
npm run test:develop   # 核心流程的浏览器测试，需要 Chrome
```

## 项目结构

| 位置 | 职责 |
| --- | --- |
| `src/project-scan.js` | 模块划分、接口与依赖分析、文档生成 |
| `src/module-groups.js` | 将文件归并为功能模块 |
| `src/claude-analysis.js` | 智能归类与推荐的提示词、结构定义和校验 |
| `src/inspirations.js` · `src/meta-prompt.js` | 开发方向与元提示词生成 |
| `src/Studio.jsx` · `src/KnowledgeGraph.jsx` · `src/PromptWorkspace.jsx` | 主界面：知识图谱与提示词工作区 |
| `src/FlowEditor.jsx` | 流程编辑器：变量、词条与自定义模块 |
| `server/` | 仅限本机访问的接口与 Claude Code CLI 适配 |
| `tests/` | 单元、接口与浏览器测试 |

完整操作见[使用说明](docs/usage.md)。

---

项目使用 Claude Code 协作开发。
