import { parseTemplate } from 'astro-eslint-parser'
import typescript from 'typescript'

const memberName = (node: typescript.Node): string | undefined => {
  if (typescript.isPropertyAccessExpression(node)) return node.name.text
  return typescript.isElementAccessExpression(node) && typescript.isStringLiteralLike(node.argumentExpression)
    ? node.argumentExpression.text
    : undefined
}

const isEnvironment = (node: typescript.Node): boolean => {
  if (!typescript.isPropertyAccessExpression(node) && !typescript.isElementAccessExpression(node)) return false
  if (memberName(node) !== 'env') return false
  const owner = node.expression
  return (
    (typescript.isMetaProperty(owner) && owner.keywordToken === typescript.SyntaxKind.ImportKeyword) ||
    (typescript.isIdentifier(owner) && owner.text === 'process')
  )
}

export const getDocumentedEnvReads = (
  filePath: string,
  content: string,
  variables: ReadonlySet<string>
): Set<string> => {
  const reads = new Set<string>()
  if (!content.includes('env')) return reads

  const record = (name: string | undefined): void => {
    if (name && variables.has(name)) reads.add(name)
  }
  const visit = (node: typescript.Node): void => {
    if (
      (typescript.isPropertyAccessExpression(node) || typescript.isElementAccessExpression(node)) &&
      isEnvironment(node.expression)
    )
      record(memberName(node))

    if (
      typescript.isVariableDeclaration(node) &&
      node.initializer &&
      isEnvironment(node.initializer) &&
      typescript.isObjectBindingPattern(node.name)
    ) {
      for (const binding of node.name.elements) {
        if (binding.dotDotDotToken) continue
        const key = binding.propertyName ?? binding.name
        if (typescript.isIdentifier(key) || typescript.isStringLiteralLike(key)) record(key.text)
        if (typescript.isComputedPropertyName(key) && typescript.isStringLiteralLike(key.expression))
          record(key.expression.text)
      }
    }
    if (reads.size < variables.size) typescript.forEachChild(node, visit)
  }

  const collect = (source: string): void => {
    const scriptKind = /\.[jt]sx$/u.test(filePath) ? typescript.ScriptKind.TSX : typescript.ScriptKind.TS
    visit(typescript.createSourceFile(filePath, source, typescript.ScriptTarget.Latest, false, scriptKind))
  }

  if (!filePath.endsWith('.astro')) {
    collect(content)
    return reads
  }

  try {
    const template = parseTemplate(content)
    template.walk(template.result.ast, (node, _parents, context) => {
      if (node.type !== 'Program' && node.type !== 'JSXExpressionContainer') return
      collect(content.slice(node.start, node.end))
      if (reads.size === variables.size) context.break()
      else context.skipChildren()
    })
  } catch {
    reads.clear()
  }
  return reads
}
