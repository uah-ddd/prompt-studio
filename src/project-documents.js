export const projectDocuments = [
  {
    key: 'studio-overview', kind: 'knowledge', title: '项目 · 产品说明', description: 'Prompt Studio 的用途与能力边界',
    document: { project: 'Prompt Studio', references: ['README.md', 'src/Studio.jsx', 'src/FlowEditor.jsx'], section: '产品说明' },
    content: '项目名称：Prompt Studio，面向模块化开发的提示词工作台。\n开发流程：扫描本地项目 → 生成模块文档 → 从知识图谱拖入提示词工作区 → 填写需求与风格 → 复制元提示词给编程助手。\n目标用户：需要组合和复用提示词的产品经理、设计师与开发者。\n核心流程：选择模块 → 配置正文与变量 → 连接模块 → 检查预览 → 导出 Prompt。\n模块包含基础提示词、项目知识、外部资源和建议内容。每个模块具有正文、使用说明及变量，可保存到模块库复用。\n编辑器在浏览器中运行，工作流和保存的模块存储于当前浏览器的 localStorage。\n外部资源由用户提供链接和参考正文。导出支持 Markdown 与 JSON；工作流文件用于恢复编辑。\n提出功能方案时，请结合这些已经存在的能力，明确目标用户、输入、操作过程与预期结果。',
    usage: '用于设计或修改 Prompt Studio 的功能。在任务要求之前提供项目背景，并结合代码结构或交互规则模块补充相关信息。', variables: {}, source: '',
  },
  {
    key: 'studio-architecture', kind: 'knowledge', title: '项目 · 代码结构', description: '代码文件职责与功能修改入口',
    document: { project: 'Prompt Studio', references: ['package.json', 'src/Studio.jsx', 'src/FlowEditor.jsx', 'src/model.js', 'src/project-documents.js', 'src/recommendations.js', 'src/BlockWorkspace.jsx', 'src/KnowledgePanel.jsx', 'src/entries.js', 'src/storage.js'], section: '代码结构' },
    content: 'Prompt Studio 使用 React、React Flow、Vite、Zod 和 lucide-react。\nsrc/main.jsx：页面入口，按地址加载主界面或流程编辑器。\nsrc/Studio.jsx：主界面，左侧 KnowledgeGraph.jsx 显示知识图谱，右侧 PromptWorkspace.jsx 编排提示词，ProjectConnect.jsx 连接项目。\nsrc/knowledge-graph.js 与 src/prompt-items.js：图谱布局，以及拖入、移出和同步文档的规则。\nsrc/FlowEditor.jsx：流程编辑器，管理画布、模块库、配置面板、弹窗、选择、撤销与重做以及浏览器保存。\nsrc/model.js：模板定义、工作流结构校验、连接排序、变量替换、Prompt 编译与画布排列。\nsrc/BlockWorkspace.jsx：单块编辑视图，管理当前模块的词条、变量、建议与预览。\nsrc/entries.js：词条模板、启用词条的正文组合与词条建议规则。\nsrc/KnowledgePanel.jsx：文档来源与流程建议面板。\nsrc/storage.js：读取浏览器保存的数据，无法解析时备份原始内容。\nsrc/read-project.js 与 src/project-scan.js：读取本地目录，分析模块、接口与依赖并生成文档。\nserver/ 与 vite.config.js：仅限本机的接口，按路径扫描项目并调用 Claude Code CLI。\nsrc/module-groups.js：将文件归并为功能模块，图谱、推荐和提示词都以此为单位。\nsrc/claude-analysis.js：智能归类与推荐的提示词、结果结构与校验，只发送接口摘要。\nsrc/tokens.js：token 数量估算。\nsrc/inspirations.js：根据项目文档和扩展点提出方向。\nsrc/meta-prompt.js：根据需求、关系和风格生成元提示词。\nsrc/project-documents.js：可加入流程的项目文档模板与来源信息。\nsrc/recommendations.js：根据任务内容和已有模块生成建议，并将采纳的模块连接到工作流。\nsrc/style.css 与 src/interactions.css：页面布局和交互样式；src/knowledge.css：项目文档、建议面板与紧凑模块样式。\ntests 目录：逻辑测试和使用真实 Chrome 的浏览器操作测试。\n修改功能时，阅读对应文件的当前内容，明确数据变化与界面变化，完成相关测试。',
    usage: '用于开发、调试或重构任务。根据涉及的功能查找文件，并结合当前代码确认实现方式。', variables: {}, source: '',
  },
  {
    key: 'studio-data', kind: 'knowledge', title: '项目 · 流程与导出', description: '模块、连接、变量和导出的数据规则',
    document: { project: 'Prompt Studio', references: ['src/model.js', 'src/entries.js', 'src/storage.js', 'tests/compiler.test.js'], section: '流程数据' },
    content: '工作流包含 version、name、nodes、edges 和 values，intent 可记录建议面板中的任务描述。\n节点使用 id、type、position 和 data；data 包含 kind、title、description、content、usage、source、variables，以及可选的 templateKey、document 来源信息和 entries 词条。\n每个词条包含 id、title、content、enabled 和可选的 templateKey；content 由启用词条按顺序组合，停用词条保留在工作流中。\n每个工作流最多 200 个模块和 1000 条连接。\n连接的 source 和 target 引用已有模块，不能形成循环。\n导出顺序遵循连接的先后关系，并行模块按照满足依赖后的加入顺序组合，独立模块也参与导出。\n正文使用双花括号包围 variable_name 来引用变量。同名变量共享工作流 values 中的值，未设置时使用连接顺序中第一个模块默认值，输入框、检查提示、预览与导出保持一致。\nPrompt 导出前检查工作流名称、模块名称、正文、变量与资源地址。\nMarkdown 与 Prompt JSON 包含替换变量后的内容；工作流 JSON 保留编辑数据，用于导入恢复。浏览器保存的数据无法读取时使用默认内容启动，原始数据保留为备份供下载。\n修改数据或导出功能时，请验证保存、刷新、导入、导出与旧工作流的兼容性。',
    usage: '用于变量、数据保存、连接规则、导入或导出相关任务。将这些规则作为修改后的验收依据。', variables: {}, source: '',
  },
  {
    key: 'studio-interaction', kind: 'knowledge', title: '项目 · 交互规则', description: '画布、面板、快捷键和手机操作',
    document: { project: 'Prompt Studio', references: ['src/Studio.jsx', 'src/FlowEditor.jsx', 'src/interactions.css', 'src/BlockWorkspace.jsx', 'src/block-workspace.css', 'tests/interactions.mjs', 'tests/entries.mjs'], section: '交互规则' },
    content: '主界面左侧是知识图谱，右侧是提示词工作区；从图谱拖动模块到上游、下游、需要修改或参考区域，手机使用节点上的加号。\n流程编辑器包含流程组合与单块编辑。流程组合面向常见的 1—5 个模块，负责连接与整体导出。\n模块库支持搜索、分类、点击添加和拖动添加；项目文档可预览后加入流程。\n画布支持模块移动、连线、框选、Shift 多选、批量删除、缩放、小地图与自动排列。点击紧凑卡片进入单块编辑。\n单块编辑的左侧管理词条及启用开关，中间编辑内容、变量和顺序，右侧提供当前模块的词条建议与即时预览。停用词条保留内容，导出仅包含启用词条。\n配置面板支持名称、说明、正文、变量、资源地址及使用说明；连接面板支持选择后续模块、添加和删除连接。\n流程视图中，Ctrl 或 Command 配合 Z、Shift+Z、D、A、S 执行撤销、重做、复制、全选和保存。单块视图支持撤销、重做与保存；文字输入区域保留文字编辑快捷键。\n弹窗支持 Tab 焦点循环与 Escape 关闭。手机通过内容词条、编辑内容、建议与预览切换单块操作区域。\n新增交互需要覆盖操作入口、成功反馈、未填写状态、错误提示、撤销与恢复，以及手机上的操作方式。',
    usage: '用于页面设计、模块尺寸、画布操作或移动端体验相关任务。检查新的操作是否覆盖键盘和手机使用场景。', variables: {}, source: '',
  },
  {
    key: 'studio-validation', kind: 'knowledge', title: '项目 · 验证方法', description: '运行命令与浏览器验收范围',
    document: { project: 'Prompt Studio', references: ['package.json', 'tests/compiler.test.js', 'tests/browser.mjs', 'tests/interactions.mjs', 'tests/knowledge.mjs'], section: '验证方法' },
    content: '在 prompt-studio 项目目录运行命令。\nnpm run dev -- --port 5174：启动本地页面。\nnpm test：检查连接排序、变量替换、结构校验、自动排列、词条组合与建议规则。\nnpm run build：构建生产文件。\nnpm run test:browser：验证拖动、连线、变量、导出、导入、刷新恢复、不同窗口尺寸与生产页面。\nnpm run test:interactions：验证自定义模块、快捷键、菜单、连接面板、错误提示与手机操作。\nnpm run test:knowledge：验证项目文档预览、建议采纳、模块尺寸与导出。\nnpm run test:resilience：验证损坏数据恢复、复制失败提示、数量上限与变量默认值。\nnpm run test:develop：验证知识图谱、拖放、灵感、模块说明与推荐、提示词导出。\nnpm run test:entries：验证单块聚焦、词条编辑与开关、排序、建议、复制、保存恢复和手机操作。\n浏览器测试使用本机 Chrome，可通过 BROWSER_PATH 指定程序位置。测试报告保存在 .checks 目录。\n功能完成后运行相关测试，记录命令和实际结果，确认导出内容与页面行为一致。',
    usage: '用于功能实现、交互修改或问题修复任务，提供具体的运行与验收方法。', variables: {}, source: '',
  },
];

export const adviceTemplates = [
  { key: 'advice-review', kind: 'suggestion', title: '建议 · 方案检查', description: '检查遗漏条件和需要确认的信息', content: '完成任务后，请检查方案中的输入条件、操作步骤、错误处理、数据保存和恢复方式。列出尚未提供的信息及其影响，并说明需要确认的具体内容。针对发现的问题给出对应的修改建议。', usage: '放在任务和项目知识之后、输出格式之前，用于补充检查要求。', variables: {}, source: '' },
  { key: 'advice-acceptance', kind: 'suggestion', title: '建议 · 验收条件', description: '为任务补充可检查的完成条件', content: '为本次任务列出可执行的验收条件。每项包含前提、用户操作和预期结果。覆盖正常流程、输入不完整、错误提示、撤销恢复及手机操作。说明需要执行的验证方法，并记录实际结果与未满足的条件。', usage: '用于功能开发和交互设计任务，在导出要求之前补充验收内容。', variables: {}, source: '' },
];
