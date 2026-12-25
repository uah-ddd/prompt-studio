import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// Windows 的 npm 入口是 .cmd，经 shell 传参不安全，因此直接定位可执行文件。
export function findClaude(env = process.env, platform = process.platform) {
  if (env.CLAUDE_CLI_PATH) return existsSync(env.CLAUDE_CLI_PATH) ? env.CLAUDE_CLI_PATH : null;
  for (const folder of (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)) {
    const candidates = platform === 'win32' ? [join(folder, 'claude.exe'), join(folder, 'node_modules/@anthropic-ai/claude-code/bin/claude.exe')] : [join(folder, 'claude')];
    const found = candidates.find((path) => existsSync(path));
    if (found) return found;
  }
  return null;
}

// CLAUDE_CLI_PATH 可以指向脚本，此时用当前 Node 运行。
function command(path) { return /\.[cm]?js$/.test(path) ? [process.execPath, [path]] : [path, []]; }

// 从 Claude Code 会话内启动时，避免子进程被当作该会话的一部分。
function childEnvironment() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key === 'CLAUDECODE' || key === 'CLAUDE_PID' || /^CLAUDE_CODE_(CHILD|SESSION|MESSAGING|ENTRYPOINT|EXECPATH)/.test(key)) delete env[key];
  return env;
}

export function claudeVersion(executable) {
  return new Promise((resolve) => {
    const [program, prefix] = command(executable);
    const child = spawn(program, [...prefix, '--version'], { windowsHide: true, timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 ? output.trim() : null));
  });
}

export function claudeArguments(schema, budget) {
  return ['-p', '--output-format', 'stream-json', '--verbose', '--json-schema', JSON.stringify(schema), '--restricted', '--strict-mcp-config', '--tools', 'Read,Glob,Grep',
    '--disallowedTools', 'Read(**/.env*)', 'Read(**/*.pem)', 'Read(**/*.key)', '--permission-mode', 'dontAsk', '--no-session-persistence', '--max-budget-usd', String(budget)];
}

export function runClaude({ executable, cwd, prompt, schema, budget = 5, timeout = 15 * 60_000, signal, onProgress = () => {} }) {
  return new Promise((resolve, reject) => {
    const [program, prefix] = command(executable);
    const child = spawn(program, [...prefix, ...claudeArguments(schema, budget)], { cwd, env: childEnvironment(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';
    let errors = '';
    let result = null;
    let stopped = '';
    const stop = (reason) => { stopped ||= reason; child.kill(); };
    const timer = setTimeout(() => stop('分析超过时间上限，已停止。'), timeout);
    const abort = () => stop('已取消分析。');
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    const consume = (line) => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === 'result') result = event;
      if (event.type === 'assistant') for (const part of event.message?.content ?? []) if (part.type === 'tool_use') onProgress({ tool: part.name, target: part.input?.file_path ?? part.input?.pattern ?? '' });
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { buffer += chunk; const lines = buffer.split('\n'); buffer = lines.pop(); lines.forEach(consume); });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { errors = `${errors}${chunk}`.slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', (error) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new Error(`无法启动 Claude Code：${error.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      if (buffer.trim()) consume(buffer);
      if (stopped) reject(new Error(stopped));
      else if (result?.subtype === 'error_max_budget_usd') reject(new Error(`已达到本次费用上限（$${budget}），没有生成结果。`));
      else if (!result || result.is_error || code !== 0) reject(new Error(`Claude Code 执行失败：${result?.result || errors.trim() || `退出码 ${code}`}`));
      else if (!result.structured_output) reject(new Error('Claude Code 没有返回结构化结果，请重试。'));
      else resolve({ output: result.structured_output, cost: result.total_cost_usd ?? null, duration: result.duration_ms ?? null });
    });
    child.stdin.end(prompt);
  });
}
