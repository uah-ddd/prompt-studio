// 替代 Claude Code CLI 的测试程序：核对只读参数，按 stream-json 格式输出，不访问网络。
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('0.0.0 (Fake Claude)'); process.exit(0); }
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const emit = (value) => console.log(JSON.stringify(value));
const tools = args[args.indexOf('--tools') + 1];
if (!args.includes('--restricted') || tools !== 'Read,Glob,Grep' || !JSON.parse(args[args.indexOf('--json-schema') + 1]).properties.modules) { emit({ type: 'result', is_error: true, result: '参数错误' }); process.exit(1); }
emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'src/orders/index.ts' } }] } });
if (prompt.includes('触发失败')) { emit({ type: 'result', is_error: true, result: '模拟的登录失效' }); process.exit(1); }
if (prompt.includes('触发等待')) await new Promise((resolve) => setTimeout(resolve, 60_000));
const idea = (title, evidence) => ({ title, reason: '订单没有账单', name: 'src/billing', goal: `为订单生成账单${prompt.includes('订阅') ? '并支持订阅' : ''}`, inputs: '订单', outputs: '账单', relations: [{ path: 'src/orders', relation: 'upstream' }, { path: 'src/none', relation: 'modify' }], evidence });
emit({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.12, duration_ms: 10, structured_output: {
  summary: '示例商店 {{x}}', modules: [{ path: 'src/orders', responsibility: '管理订单', interfaces: ['createOrder(): 创建订单'], rules: ['金额不可为负'], extension: '新增状态' }, { path: 'src/none', responsibility: '虚构模块', interfaces: [], rules: [], extension: '' }],
  ideas: [idea('增加计费模块', ['src/orders/index.ts:1']), idea('缺少依据的方向', ['src/none.ts', '../outside.txt'])],
} });
