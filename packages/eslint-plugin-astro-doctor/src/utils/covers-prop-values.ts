import type { Rule } from 'eslint'
import ts from 'typescript'

import { MAX_IMAGE_DIMENSION_STEPS } from '../constants.js'

export interface SizeProp {
  readonly name: string
  readonly fallback: string
  readonly declaration: object
}

interface TypeScriptServices {
  readonly esTreeNodeToTSNodeMap: WeakMap<object, ts.Node>
}

const hasNodeMap = (services: unknown): services is TypeScriptServices =>
  typeof services === 'object' &&
  services !== null &&
  'esTreeNodeToTSNodeMap' in services &&
  services.esTreeNodeToTSNodeMap instanceof WeakMap

export const coversPropValues = (context: Rule.RuleContext, prop: SizeProp, keys: ReadonlySet<string>): boolean => {
  const services: unknown = context.sourceCode.parserServices
  if (!hasNodeMap(services)) return true
  const source = services.esTreeNodeToTSNodeMap.get(context.sourceCode.ast)
  if (!source || !ts.isSourceFile(source)) return true

  const declarations = new Map<string, ts.TypeNode | ts.InterfaceDeclaration>()
  for (const statement of source.statements) {
    if (ts.isTypeAliasDeclaration(statement)) declarations.set(statement.name.text, statement.type)
    if (ts.isInterfaceDeclaration(statement)) declarations.set(statement.name.text, statement)
  }

  let steps = 0
  const covers = (type: ts.TypeNode | ts.InterfaceDeclaration, property?: string): boolean => {
    steps += 1
    if (steps > MAX_IMAGE_DIMENSION_STEPS) return false
    if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) {
      const resolved = declarations.get(type.typeName.text)
      return resolved ? covers(resolved, property) : property !== undefined
    }
    if (ts.isParenthesizedTypeNode(type)) return covers(type.type, property)
    if (ts.isUnionTypeNode(type)) return type.types.every(member => covers(member, property))
    if (property !== undefined) {
      if (ts.isIntersectionTypeNode(type)) return type.types.every(member => covers(member, property))
      if (!ts.isTypeLiteralNode(type) && !ts.isInterfaceDeclaration(type)) return false
      for (const member of type.members) {
        if (!ts.isPropertySignature(member) || !(ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)))
          continue
        if (member.name.text === property) return Boolean(member.type && covers(member.type))
      }
      if (!ts.isInterfaceDeclaration(type) || !type.heritageClauses) return true
      return type.heritageClauses.every(clause =>
        clause.types.every(base => {
          const parent = ts.isIdentifier(base.expression) && declarations.get(base.expression.text)
          return !parent || covers(parent, property)
        })
      )
    }
    if (
      ts.isIndexedAccessTypeNode(type) &&
      ts.isLiteralTypeNode(type.indexType) &&
      ts.isStringLiteral(type.indexType.literal)
    ) {
      return covers(type.objectType, type.indexType.literal.text)
    }
    return ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)
      ? keys.has(type.literal.text)
      : type.kind === ts.SyntaxKind.UndefinedKeyword
  }

  const declaration = services.esTreeNodeToTSNodeMap.get(prop.declaration)
  const annotation = declaration && ts.isVariableDeclaration(declaration) ? declaration.type : undefined
  const props = annotation ?? declarations.get('Props')
  return !props || covers(props, prop.name)
}
