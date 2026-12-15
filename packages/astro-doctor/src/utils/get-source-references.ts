import { parseTemplate } from 'astro-eslint-parser'
import { parseFragment } from 'parse5'
import typescript from 'typescript'

interface SourceReferences {
  readonly paths: Set<string>
  readonly globs: string[][]
  dynamic: boolean
}

const isGlobCall = (callee: typescript.Expression): boolean => {
  if (!typescript.isPropertyAccessExpression(callee) || callee.name.text !== 'glob') return false

  const owner = callee.expression

  return typescript.isMetaProperty(owner) || (typescript.isIdentifier(owner) && owner.text === 'Astro')
}

export const getSourceReferences = (filePath: string, content: string): SourceReferences => {
  const references: SourceReferences = { paths: new Set(), globs: [], dynamic: false }

  const addPath = (value: string) => {
    if (!value || /^(?:[a-z]+:|\/\/)/iu.test(value)) return

    references.paths.add(value)

    if (/\s(?:\d+[wx])(?:,|$)/u.test(value)) {
      for (const source of value.split(',')) {
        const [path] = source.trim().split(/\s+/u)

        if (path) references.paths.add(path)
      }
    }
  }

  const visit = (node: typescript.Node): void => {
    if (typescript.isCallExpression(node)) {
      const callee = node.expression
      const [argument] = node.arguments

      if (isGlobCall(callee)) {
        const patterns = argument && typescript.isArrayLiteralExpression(argument) ? argument.elements : [argument]
        const literals: string[] = []

        for (const pattern of patterns) {
          if (pattern && typescript.isStringLiteralLike(pattern)) literals.push(pattern.text)
          else references.dynamic = true
        }

        references.globs.push(literals)
        return
      }

      if (
        (callee.kind === typescript.SyntaxKind.ImportKeyword ||
          (typescript.isIdentifier(callee) && callee.text === 'require')) &&
        (!argument || !typescript.isStringLiteralLike(argument))
      ) {
        references.dynamic = true
      }
    }

    if (typescript.isStringLiteralLike(node)) addPath(node.text)

    if (typescript.isTemplateExpression(node) && node.head.text.includes('/')) {
      const pattern = node.head.text + node.templateSpans.map(span => `*${span.literal.text}`).join('')

      if (/\.\w+$/u.test(pattern) && !/^(?:[a-z]+:|\/\/)/iu.test(pattern)) {
        references.globs.push([pattern])
        references.dynamic = true
      }
    }

    typescript.forEachChild(node, visit)
  }

  const readScript = (script: string) => {
    const scriptKind = /\.[cm]?[jt]s$/u.test(filePath) ? typescript.ScriptKind.TS : typescript.ScriptKind.TSX

    visit(typescript.createSourceFile(filePath, script, typescript.ScriptTarget.Latest, false, scriptKind))
  }

  const readUrls = (text: string) => {
    for (const match of text.matchAll(
      /(?:url\(\s*|@import\s+|\]\(\s*|^\s*(?:layout|image|cover|src|poster):\s*)["']?([^\s"')]+)/gimu
    )) {
      if (match[1]) addPath(match[1])
    }
  }

  const readText = (text: string) => {
    for (const part of text.split(/\/\*[\s\S]*?\*\//u)) {
      readUrls(part)

      for (const match of part.matchAll(/["']([^"'\r\n]+)["']/gu)) {
        if (match[1]) addPath(match[1])
      }
    }
  }

  if (filePath.endsWith('.astro')) {
    const template = parseTemplate(content)

    template.walk(template.result.ast, (node, _parents, context) => {
      const source = content.slice(node.start, node.end)

      if (node.type === 'Program' || node.type === 'JSXExpressionContainer') {
        readScript(source)
        context.skipChildren()
      } else if (node.type === 'Literal' && 'value' in node && typeof node.value === 'string') {
        addPath(node.value)
        readUrls(node.value)
      } else if (node.type === 'JSXText') {
        readUrls(source)
      }
    })
  } else if (/\.[cm]?[jt]sx?$/u.test(filePath)) {
    readScript(content)
  } else if (/\.(?:html?|vue|svelte|mdx?)$/iu.test(filePath)) {
    const pending = [...parseFragment(content).childNodes]

    for (const node of pending) {
      if ('value' in node) {
        if (node.parentNode?.nodeName === 'script') readScript(node.value)
        else readText(node.value)
      }
      if (!('tagName' in node)) continue

      for (const attribute of node.attrs) {
        addPath(attribute.value)
        readText(attribute.value)
      }

      const children = 'content' in node ? node.content.childNodes : node.childNodes
      for (const child of children) pending.push(child)
    }
  } else {
    readText(content)
  }

  return references
}
