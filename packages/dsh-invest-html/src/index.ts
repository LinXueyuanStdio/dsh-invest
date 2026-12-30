import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.ChildNode;

// 上游片段的嵌套深度不可控。逐层取文本，实体只交给解析器解码一次。
function* walk(root: DefaultTreeAdapterTypes.ParentNode, stopAt?: string) {
  const stack: Node[] = root.childNodes.slice().reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if ('tagName' in node) {
      if (['script', 'style', 'template', 'noscript'].includes(node.tagName)) continue;
      if (node.tagName !== stopAt) {
        for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
      }
    }
    yield node;
  }
}

function textOf(root: DefaultTreeAdapterTypes.ParentNode): string {
  let result = '';
  for (const node of walk(root)) {
    if ('value' in node) result += node.value;
  }
  return result.replaceAll('\u00a0', ' ').trim();
}

/** 结果仅供纯文本场景使用，可能含有字面量尖括号。 */
export function plainText(html: string): string {
  return textOf(parseFragment(html));
}

export function* tableRows(html: string): Generator<string[]> {
  for (const node of walk(parseFragment(html), 'tr')) {
    if (!('tagName' in node) || node.tagName !== 'tr') continue;
    const cells: string[] = [];
    for (const child of node.childNodes) {
      if ('tagName' in child && child.tagName === 'td') cells.push(textOf(child));
    }
    if (cells.length) yield cells;
  }
}
