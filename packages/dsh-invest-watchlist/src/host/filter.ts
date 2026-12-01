/**
 * 静态选股条件：一个**受限表达式**的编译器。
 *
 * 模型生成的是文本，不是可执行 JS：只允许字段、数字/字符串字面量、比较运算符、
 * `&&`、`||`、`!` 与括号。没有函数调用、属性访问、赋值或网络能力。刷新时只对
 * 候选池求值，不再调用模型。
 *
 * @module dsh-invest-watchlist/host/filter
 */

/** 表达式可读取的字段。 */
export interface FilterCandidate {
  readonly price?: number;
  readonly pct?: number;
  readonly amount?: number;
  readonly code?: string;
  readonly name?: string;
  readonly market?: string;
  readonly base?: string;
  readonly quote?: string;
  readonly status?: string;
  readonly assetClass?: string;
  readonly type?: string;
}

type Value = number | string | boolean | undefined;

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: '>' | '>=' | '<' | '<=' | '==' | '!=' }
  | { kind: 'and' }
  | { kind: 'or' }
  | { kind: 'not' }
  | { kind: 'lp' }
  | { kind: 'rp' };

/** 词法错误。 */
export class FilterError extends Error {}

const FIELDS = new Set([
  'price', 'pct', 'amount', 'code', 'name',
  'market', 'base', 'quote', 'status', 'assetClass', 'type',
]);
const NUMBER = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i;

/** 把表达式切成 token。 */
function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < input.length) {
    const char = input[index]!;
    if (/\s/.test(char)) { index += 1; continue; }
    if (char === '&' && input[index + 1] === '&') { tokens.push({ kind: 'and' }); index += 2; continue; }
    if (char === '|' && input[index + 1] === '|') { tokens.push({ kind: 'or' }); index += 2; continue; }
    if (char === '!') {
      if (input[index + 1] === '=') { tokens.push({ kind: 'op', value: '!=' }); index += 2; }
      else { tokens.push({ kind: 'not' }); index += 1; }
      continue;
    }
    if (char === '>' || char === '<' || char === '=') {
      const next = input[index + 1];
      if (next === '=') { tokens.push({ kind: 'op', value: `${char}=` as '>=' | '<=' | '==' }); index += 2; }
      else if (char === '=') throw new FilterError('单个 = 不是比较运算符,请用 ==');
      else { tokens.push({ kind: 'op', value: char as '>' | '<' }); index += 1; }
      continue;
    }
    if (char === '(') { tokens.push({ kind: 'lp' }); index += 1; continue; }
    if (char === ')') { tokens.push({ kind: 'rp' }); index += 1; continue; }
    if (char === '"' || char === "'") {
      const quote = char;
      let text = '';
      index += 1;
      while (index < input.length && input[index] !== quote) {
        text += input[index];
        index += 1;
      }
      if (index >= input.length) throw new FilterError('字符串缺少结束引号');
      index += 1;
      tokens.push({ kind: 'string', value: text });
      continue;
    }
    if (/\d/.test(char)) {
      const match = NUMBER.exec(input.slice(index));
      if (match === null) throw new FilterError('数字格式不对');
      tokens.push({ kind: 'number', value: Number(match[0]) });
      index += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      let name = '';
      while (index < input.length && /[A-Za-z0-9_]/.test(input[index]!)) {
        name += input[index];
        index += 1;
      }
      if (!FIELDS.has(name)) throw new FilterError(`不支持的字段:${name}`);
      tokens.push({ kind: 'ident', value: name });
      continue;
    }
    throw new FilterError(`无法识别的字符:${char}`);
  }
  return tokens;
}

type Expr =
  | { kind: 'value'; value: number | string }
  | { kind: 'field'; field: keyof FilterCandidate }
  | { kind: 'compare'; op: '>' | '>=' | '<' | '<=' | '==' | '!='; left: Expr; right: Expr }
  | { kind: 'and'; left: Expr; right: Expr }
  | { kind: 'or'; left: Expr; right: Expr }
  | { kind: 'not'; value: Expr };

class Parser {
  private index = 0;
  constructor(private readonly tokens: readonly Token[]) {}

  private peek(): Token | undefined { return this.tokens[this.index]; }
  private next(): Token | undefined { const token = this.tokens[this.index]; this.index += 1; return token; }

  parse(): Expr {
    const expression = this.parseOr();
    if (this.index !== this.tokens.length) throw new FilterError('表达式末尾有多余内容');
    return expression;
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.peek()?.kind === 'or') {
      this.next();
      left = { kind: 'or', left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseUnary();
    while (this.peek()?.kind === 'and') {
      this.next();
      left = { kind: 'and', left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.peek()?.kind === 'not') {
      this.next();
      return { kind: 'not', value: this.parseUnary() };
    }
    if (this.peek()?.kind === 'lp') {
      this.next();
      const inner = this.parseOr();
      if (this.next()?.kind !== 'rp') throw new FilterError('括号没有闭合');
      return inner;
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    const left = this.parseValue();
    const op = this.peek();
    if (op?.kind !== 'op') return left;
    this.next();
    return { kind: 'compare', op: op.value, left, right: this.parseValue() };
  }

  private parseValue(): Expr {
    const token = this.next();
    if (token === undefined) throw new FilterError('表达式不完整');
    if (token.kind === 'number' || token.kind === 'string') return { kind: 'value', value: token.value };
    if (token.kind === 'ident') return { kind: 'field', field: token.value as keyof FilterCandidate };
    throw new FilterError('这里需要一个字段或字面量');
  }
}

/** 求值。布尔上下文只认真正的比较结果,缺字段为 false。 */
function evaluate(expression: Expr, candidate: FilterCandidate): Value {
  const valueOf = (expr: Expr): Value => {
    if (expr.kind === 'value') return expr.value;
    if (expr.kind === 'field') return candidate[expr.field];
    if (expr.kind === 'not') return !truthy(valueOf(expr.value));
    if (expr.kind === 'and') {
      const left = valueOf(expr.left);
      if (!truthy(left)) return false;
      return Boolean(valueOf(expr.right));
    }
    if (expr.kind === 'or') {
      if (truthy(valueOf(expr.left))) return true;
      return Boolean(valueOf(expr.right));
    }
    const left = valueOf(expr.left);
    const right = valueOf(expr.right);
    if (left === undefined || right === undefined) return false;
    switch (expr.op) {
      case '>': return Number(left) > Number(right);
      case '>=': return Number(left) >= Number(right);
      case '<': return Number(left) < Number(right);
      case '<=': return Number(left) <= Number(right);
      case '==': return left === right || String(left) === String(right);
      case '!=': return !(left === right || String(left) === String(right));
      default: return false;
    }
  };
  return valueOf(expression);
}

function truthy(value: Value): boolean {
  return value === true;
}

/**
 * 编译过滤条件。
 * @param source - 模型生成的表达式。
 * @returns 判断函数;非法表达式抛 {@link FilterError}。
 */
export function compileFilter(source: string): (candidate: FilterCandidate) => boolean {
  const code = source.trim();
  if (code === '') throw new FilterError('过滤条件不能为空');
  if (code.length > 500) throw new FilterError('过滤条件超过 500 字符');
  const expression = new Parser(tokenize(code)).parse();
  return (candidate) => truthy(evaluate(expression, candidate));
}

/**
 * 对候选池执行过滤条件。
 * @param code - 表达式。
 * @param candidates - 候选。
 * @returns 命中的候选;表达式非法时抛错。
 */
export function filterCandidates<T extends FilterCandidate>(code: string, candidates: readonly T[]): T[] {
  const predicate = compileFilter(code);
  return candidates.filter((candidate) => predicate(candidate));
}
