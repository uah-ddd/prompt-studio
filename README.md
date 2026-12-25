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

Prompt Studio 把这段准备工作变成可视化流程：从真实代码中提取上下文，帮你找到值得开发的方向，再整理成一份结构完整的开发任务书。

## 核心体验

| | |
| --- | --- |
| **读懂项目** | 把模块、接口、依赖和测试整理成知识图谱，悬停即可看清上下游 |
| **提供灵感** | 从项目记录的限制和已有扩展点中寻找方向；也可以调用本机 Claude Code 阅读源码，给出附带文件依据的建议 |
| **拖拽组织** | 把模块从图谱拖进工作区，标明它是上游、下游、需要修改还是参考，只有拖入的内容会写进提示词 |
| **生成提示词** | 5 种工作风格：先规划后实现、规格驱动、测试先行、小步精简、方案探索，适配 Claude Code、Codex 等工具 |

![查看模块详情与依赖，同时预览生成的提示词](docs/images/preview.png)

## 技术亮点

**静态分析与大模型分工。** 模块清单和依赖关系由确定性的扫描得出，大模型只负责理解职责、约束和业务方向。模型返回的内容经过 Zod 结构校验，指向不存在模块的内容、没有有效文件依据的建议会被自动丢弃。

**安全地连接本机 CLI。** 本地接口校验 Host、Origin 和请求类型，防止其他网页借它读取磁盘。Claude Code 只能读取和搜索所选目录，不能执行命令或修改文件，支持实时进度、取消、超时和单次费用上限。

**跨语言依赖分析。** 不依赖编译环境，识别 JavaScript/TypeScript、Python、Go、Java 和 Kotlin 的项目内依赖，并根据目录结构自动划分模块。

**重视用户数据。** 本地保存损坏时自动备份原始内容并正常启动；连备份都无法写入时停止保存，避免覆盖。编辑过程支持撤销与重做、循环连接检查和旧文件兼容。

```mermaid
flowchart LR
    A[本地项目] --> B[静态扫描<br/>模块 · 接口 · 依赖]
    A -. 只读 .-> C[Claude Code CLI<br/>职责 · 约束 · 方向]
    B --> C
    B --> D[知识图谱]
    C --> E[结构与依据校验] --> D
    D -->|拖拽| F[提示词工作区]
    G[业务需求 + 风格] --> H[元提示词]
    F --> H
    H --> I[Claude Code / Codex]
```

## 在真实项目上验证

用一个 64 个文件的 Python 项目走完了整个流程：

- **发现问题并修正。** 第一版把 24 个文件的核心包识别成 1 个模块，灵感规则还会给已经是统一入口的模块再套一层。修正后，整个项目识别出 21 个模块；按依赖数量猜测的规则被删除，改为只使用有依据的来源。
- **深入分析。** Claude Code 用 138 秒、约 1 美元，补全 19 个模块的说明并提出 5 个开发方向，每个方向都附有存在的文件作为依据。
- **交给 AI 执行。** 两个 AI 代理在隔离副本中开发同一功能，一个使用生成的提示词，一个只拿到一句话需求。两者都报告完成了功能并通过测试，单次对比**没有显示提示词带来明显优势**。这次使用的是仅含静态扫描资料的版本，深入分析版本的效果有待更多任务验证。

自动化测试包括 41 项单元与接口测试，以及 6 组真实 Chrome 端到端测试，覆盖拖拽、撤销、导入导出、异常恢复和移动端。

## 快速开始

需要 Node.js 20.19+ 或 22.12+。

```sh
git clone https://github.com/uah-ddd/prompt-studio.git
cd prompt-studio
npm install
npm run dev -- --port 5174
```

打开终端显示的地址，填写项目路径即可开始。深入分析需要安装并登录 [Claude Code](https://claude.com/claude-code)，代码内容会发送给模型服务；普通扫描完全在本地完成。

```sh
npm test               # 单元与接口测试
npm run test:develop   # 核心流程的浏览器测试，需要 Chrome
```

## 项目结构

| 位置 | 职责 |
| --- | --- |
| `src/project-scan.js` | 模块划分、接口与依赖分析、文档生成 |
| `src/claude-analysis.js` | 大模型分析的提示词、结构定义与结果校验 |
| `src/inspirations.js` · `src/meta-prompt.js` | 开发方向与元提示词生成 |
| `src/Studio.jsx` · `src/KnowledgeGraph.jsx` · `src/PromptWorkspace.jsx` | 主界面：知识图谱与提示词工作区 |
| `src/FlowEditor.jsx` | 流程编辑器：变量、词条与自定义模块 |
| `server/` | 仅限本机访问的接口与 Claude Code CLI 适配 |
| `tests/` | 单元、接口与浏览器测试 |

完整操作见[使用说明](docs/usage.md)。

## 当前限制

- 静态分析不识别动态导入、依赖注入和自定义路径别名
- 手动编辑过的模块文档不会随重新扫描更新
- 提示词对开发质量的提升还需要更多任务的对照实验

---

项目使用 Claude Code 协作开发。
