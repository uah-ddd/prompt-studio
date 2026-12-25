// 替代 Claude Code CLI 的测试程序：核对参数并返回固定结果，不访问网络。
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('0.0.0 (Fake Claude)'); process.exit(0); }
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const finish = (value) => { console.log(JSON.stringify({ type: 'result', is_error: false, total_cost_usd: 0.002, duration_ms: 10, ...value })); process.exit(value.is_error ? 1 : 0); };
if (!args.includes('--restricted') || args[args.indexOf('--tools') + 1] !== '') finish({ is_error: true, result: '参数错误' });
if (prompt.includes('触发失败')) finish({ is_error: true, result: '模拟的登录失效' });
if (prompt.includes('触发等待')) await new Promise((resolve) => setTimeout(resolve, 60_000));
finish({ structured_output: prompt.includes('<需求>')
  ? { modules: [{ path: '交易流程', relation: 'modify', reason: '计费接入交易' }, { path: 'src/none', relation: 'modify', reason: '虚构' }, { path: 'src/orders', relation: 'upstream', reason: '提供订单' }, { path: '基础能力', relation: 'reference', reason: '复用请求' }] }
  : { summary: '示例商店 {{x}}', groups: [{ name: '交易流程', description: '管理订单与支付', files: [{ path: 'src/orders', description: '管理订单的创建' }, { path: 'src/payment', description: '处理支付' }, { path: 'src/none', description: '虚构模块' }] }, { name: '基础能力', description: '网络请求', files: [{ path: 'src/shared', description: '封装请求' }, { path: 'src/orders', description: '重复' }] }] } });
