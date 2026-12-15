import { parseTemplate } from 'astro-eslint-parser'
import typescript from 'typescript'

interface ServerRenderingFeature {
  readonly index: number
  readonly feature: 'server:defer' | 'prerender = false'
}

const findPrerenderOptOut = (content: string, offset: number): ServerRenderingFeature | undefined => {
  const source = typescript.createSourceFile('route.ts', content, typescript.ScriptTarget.Latest)

  for (const statement of source.statements) {
    if (!typescript.isVariableStatement(statement)) continue
    if (!statement.modifiers?.some(modifier => modifier.kind === typescript.SyntaxKind.ExportKeyword)) continue
    if (!(statement.declarationList.flags & typescript.NodeFlags.Const)) continue

    const [declaration] = statement.declarationList.declarations

    if (
      declaration &&
      typescript.isIdentifier(declaration.name) &&
      declaration.name.text === 'prerender' &&
      declaration.initializer?.kind === typescript.SyntaxKind.FalseKeyword
    ) {
      return { feature: 'prerender = false', index: offset + statement.getStart(source) }
    }
  }

  return undefined
}

export const getServerRenderingFeature = (
  content: string,
  isAstroFile: boolean,
  isRoute: boolean
): ServerRenderingFeature | undefined => {
  const checkPrerender = isRoute && content.includes('prerender')
  const checkDirective = isAstroFile && content.includes('server:defer')

  if (!checkPrerender && !checkDirective) return undefined
  if (!isAstroFile) return findPrerenderOptOut(content, 0)

  let template: ReturnType<typeof parseTemplate>

  try {
    template = parseTemplate(content)
  } catch {
    return undefined
  }

  const { frontmatter } = template.result.ast

  if (checkPrerender && frontmatter) {
    const { start, end } = frontmatter.program
    const optOut = findPrerenderOptOut(content.slice(start, end), start)

    if (optOut) return optOut
  }

  if (!checkDirective) return undefined

  let feature: ServerRenderingFeature | undefined

  template.walk(template.result.ast, (node, parents, context) => {
    if (node.type === 'AstroScript' || node.type === 'AstroFrontmatter') context.skipChildren()

    if (node.type !== 'JSXAttribute') return

    const [opening] = parents

    if (opening?.type !== 'JSXOpeningElement' || !/[A-Z]/u.test(content.charAt(opening.start + 1))) return
    if (!/^server:defer(?:\s*=\s*\{\s*true\s*\})?$/u.test(content.slice(node.start, node.end))) return

    feature = { feature: 'server:defer', index: node.start }
    context.break()
  })

  return feature
}
