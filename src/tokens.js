// 不依赖具体模型分词器的估算：中日韩字符约 1 个 token，其余约 4 个字符 1 个 token。
export function estimateTokens(text) {
  const wide = (text.match(/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/g) ?? []).length;
  return Math.ceil(wide + (text.length - wide) / 4);
}
export const tokenLabel = (count) => count >= 1000 ? `约 ${(count / 1000).toFixed(1)}k tokens` : `约 ${count} tokens`;
