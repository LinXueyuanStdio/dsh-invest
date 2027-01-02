import { validateArgs } from '../../src/host/actions/args.ts';
import type { ActionArgsSchema } from '../../src/shared/actions.ts';

/** 按调用方收到的 JSON 校验；对象中值为 undefined 的字段会在传输时消失。 */
export function returnError(name: string, schema: ActionArgsSchema, result: unknown): string | undefined {
  let wire: unknown;
  try {
    wire = JSON.parse(JSON.stringify(result));
  } catch {
    return name + '.returns 不能序列化为 JSON';
  }
  // 与参数检查使用同一套类型、必填、枚举和联合分支规则。声明 properties 的对象
  // 默认封闭；动态列须显式声明 additionalProperties。诊断只包含字段路径和约束。
  const error = validateArgs(schema, wire);
  return error?.replace(/\bargs(?=[.\[\s])/g, name + '.returns').replace('未知参数', '未声明的返回字段');
}

export function missingResults(names: readonly string[], seen: ReadonlySet<string>): string[] {
  return names.filter(name => !seen.has(name)).sort();
}
