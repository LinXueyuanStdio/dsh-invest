import { validateArgs } from '../../../src/host/actions/args.ts';
import { META_ACTION_ARGS } from '../../../src/host/actions/tool.ts';
import type { InvestActionInfo } from '../../../src/shared/actions.ts';

/** 只读契约。示例可以包含写操作或快照占位符，不能实际派发。 */
export function checkGuide(markdown: string, actions: readonly InvestActionInfo[]): string[] {
  const names = new Set(actions.map(action => action.name));
  const prefixes = new Set(actions.map(action => action.name.split('.')[0]));
  const schemas = new Map(actions.map(action => [action.name, action.args]));
  for (const [name, schema] of Object.entries(META_ACTION_ARGS)) schemas.set(name, schema);
  const errors: string[] = [];
  let fenced = 0;
  let inline = 0;

  function checkCall(text: string): string | undefined {
    const call = JSON.parse(text);
    const envelope = validateArgs({
      type: 'object', required: ['name'], additionalProperties: false,
      properties: { name: { type: 'string' }, args: { type: 'object' } },
    }, call);
    if (envelope) return envelope;
    const { name, args = {} } = call;
    const schema = schemas.get(name);
    if (!schema) return `未注册的动作 ${name}`;
    const invalid = validateArgs(schema, args, name);
    if (invalid) return `${name} ${invalid}`;
    if (name === 'view_action' && !names.has(args.actionName)) {
      return `view_action 找不到 ${args.actionName}`;
    }
    if (name === 'list_actions' && args.query) {
      const pattern = new RegExp(args.query, 'i');
      if (!actions.some(action => pattern.test(action.name) || pattern.test(action.title))) {
        return `list_actions 没有匹配 ${args.query} 的动作`;
      }
    }
    return undefined;
  }

  // 本页的 JSON 代码块和行内对象都是完整调用。先提取代码再解析，语法错误也要报出。
  function checkAt(location: string, text: string) {
    try {
      const error = checkCall(text);
      if (error) errors.push(`${location} ${error}`);
    } catch (error) {
      errors.push(`${location} ${String(error)}`);
    }
  }
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const location = `apps/docs/content/invest-action.mdx:${i + 1}`;
    if (/^\s*```/.test(line)) {
      const start = i + 1;
      while (++i < lines.length && lines[i]!.trim() !== '```') { /* 查找结尾 */ }
      if (i === lines.length) errors.push(`${location} 代码块未闭合`);
      if (/^\s*```json\b/i.test(line)) {
        fenced++;
        checkAt(location, lines.slice(start, i).join('\n'));
      }
      continue;
    }
    for (const match of line.matchAll(/`([^`]+)`/g)) {
      const span = match[1]!.trim();
      if (span.startsWith('{')) {
        inline++;
        checkAt(location, span);
      } else if (span.includes('.') && prefixes.has(span.split('.')[0]) && !names.has(span)) {
        errors.push(`${location} 未注册的动作 ${span}`);
      }
    }
  }
  if (!fenced || !inline) errors.push('invest-action.mdx 缺少 JSON 代码块或行内调用示例');
  return errors;
}
