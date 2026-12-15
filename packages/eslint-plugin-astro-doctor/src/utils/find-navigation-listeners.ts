import ts from 'typescript'
import { getListenerContext, type ListenerContext } from './get-listener-context.js'
import { getListenerOptions, type ListenerOptions } from './get-listener-options.js'

const NAVIGATION_EVENTS = new Set([
  'astro:before-preparation',
  'astro:after-preparation',
  'astro:before-swap',
  'astro:after-swap',
  'astro:page-load'
])

interface Listener extends ListenerOptions {
  readonly target: string
  readonly method: string
  readonly event: string
  readonly handler: ts.Expression
  readonly position: number
}

const getListener = (node: ts.Node, context: ListenerContext): Listener | undefined => {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined

  const { expression: target, name } = node.expression
  if (!ts.isIdentifier(target) || !['document', 'window'].includes(target.text)) return undefined
  if (name.text !== 'addEventListener' && name.text !== 'removeEventListener') return undefined

  const [event, handler, options] = node.arguments
  if (!event || !ts.isStringLiteralLike(event) || !handler) return undefined

  return {
    target: target.text,
    method: name.text,
    event: event.text,
    handler,
    position: node.getStart(context.source),
    ...getListenerOptions(options && (context.options.get(options) ?? options))
  }
}

const findCallback = (handler: ts.Expression, scope: ts.Node): ts.ConciseBody | undefined => {
  if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) return handler.body
  if (!ts.isIdentifier(handler) || !(ts.isSourceFile(scope) || ts.isBlock(scope))) return undefined

  for (const statement of scope.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === handler.text) return statement.body
    if (!ts.isVariableStatement(statement)) continue

    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!ts.isIdentifier(name) || name.text !== handler.text || !initializer) continue
      if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) return initializer.body
    }
  }

  return undefined
}

const referencesHandler = (handler: ts.Expression, scope: ts.Node): boolean => {
  if (!ts.isIdentifier(handler)) return false
  const sameName = (declaration: ts.NamedDeclaration) =>
    declaration.name && ts.isIdentifier(declaration.name) && declaration.name.text === handler.text

  for (let parent = handler.parent; parent && parent !== scope; parent = parent.parent) {
    if (ts.isFunctionLike(parent) && parent.parameters.some(sameName)) return false
    if (!ts.isBlock(parent)) continue
    for (const statement of parent.statements) {
      if (ts.isFunctionDeclaration(statement) && sameName(statement)) return false
      if (ts.isVariableStatement(statement) && statement.declarationList.declarations.some(sameName)) return false
    }
  }

  return true
}

const getUnmanagedListeners = (body: ts.ConciseBody | ts.SourceFile, context: ListenerContext): Listener[] => {
  const added: Listener[] = []
  const removed: { listener: Listener; deferred: boolean }[] = []

  const visit = (node: ts.Node, deferred = false): void => {
    if (ts.isFunctionLike(node)) return

    const listener = getListener(node, context)
    if (listener?.method === 'removeEventListener') {
      if (referencesHandler(listener.handler, body)) removed.push({ listener, deferred })
    } else if (listener && !deferred) {
      const callback = findCallback(listener.handler, body)
      if (callback && !listener.managed && !context.guarded.has(node)) added.push(listener)
      if (callback && NAVIGATION_EVENTS.has(listener.event)) visit(callback, true)
    }

    ts.forEachChild(node, child => {
      visit(child, deferred)
    })
  }

  if (ts.isSourceFile(body)) {
    for (const statement of body.statements) {
      if (ts.isExpressionStatement(statement)) visit(statement)
    }
  } else visit(body)

  return added.filter(
    ({ event, handler, target, capture, position }) =>
      !removed.some(
        ({ listener: removal, deferred }) =>
          (deferred || removal.position > position) &&
          capture !== undefined &&
          removal.capture === capture &&
          removal.target === target &&
          removal.event === event &&
          ts.isIdentifier(removal.handler) &&
          ts.isIdentifier(handler) &&
          removal.handler.text === handler.text
      )
  )
}

export const findNavigationListeners = (script: string, reruns: boolean): Listener[] => {
  if ((!reruns && !script.includes('astro:')) || !script.includes('addEventListener')) return []

  const source = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, true)
  const context = getListenerContext(source, reruns)
  const listeners = new Map<number, Listener>()

  if (reruns) {
    for (const added of getUnmanagedListeners(source, context)) listeners.set(added.position, added)
  }

  const visit = (node: ts.Node): void => {
    const listener = getListener(node, context)

    if (listener?.method === 'addEventListener' && !listener.managed && NAVIGATION_EVENTS.has(listener.event)) {
      const body = findCallback(listener.handler, source)
      if (body) {
        for (const added of getUnmanagedListeners(body, context)) listeners.set(added.position, added)
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(source)
  return [...listeners.values()]
}
