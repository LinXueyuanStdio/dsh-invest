/** 只检查普通模块中的具名类型。类型查询和带解析选项的导入不能直接提升。 */
export default {
  meta: { name: 'invest' },
  rules: {
    'no-inline-import-type': {
      create(context) {
        return {
          TSImportType(node) {
            if (!node.qualifier || node.options || node.parent.type === 'TSTypeQuery') return;
            // 给全局脚本添加顶层 import 会改变声明的作用域。模块增强也保留原有写法。
            if (context.sourceCode.ast.sourceType !== 'module') return;
            if (context.sourceCode.getAncestors(node).some((parent) => parent.type === 'TSModuleDeclaration')) return;
            context.report({ node, message: '请在文件顶部用 import type 或已有导入的 type 成员引用此类型。' });
          },
        };
      },
    },
  },
};
