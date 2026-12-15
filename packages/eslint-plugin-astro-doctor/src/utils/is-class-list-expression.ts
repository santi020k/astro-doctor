import type { AstroAttributeNode } from './astro-ast.js'

export const isClassListExpression = ({ expression }: AstroAttributeNode): boolean => {
  if (!expression || !('quasis' in expression || ('left' in expression && expression.operator === '+'))) return false

  const parts: (string | NonNullable<AstroAttributeNode['expression']>)[] = []
  const append = (part: AstroAttributeNode['expression']): void => {
    if (!part) return
    if ('left' in part && part.operator === '+') {
      append(part.left)
      append(part.right)
    } else if ('quasis' in part) {
      for (const [index, quasi] of part.quasis.entries()) {
        if (quasi.value.cooked) parts.push(quasi.value.cooked)
        append(part.expressions[index])
      }
    } else if ('value' in part && typeof part.value === 'string') {
      if (part.value) parts.push(part.value)
    } else parts.push(part)
  }

  append(expression)
  return parts.some((part, index) => {
    if (typeof part === 'string') return false
    const before = parts[index - 1]
    const after = parts[index + 1]
    const startsClass = before === undefined || (typeof before === 'string' && /\s$/u.test(before))
    const endsClass = after === undefined || (typeof after === 'string' && /^\s/u.test(after))
    return (
      (startsClass && endsClass) ||
      ('consequent' in part &&
        [part.consequent, part.alternate].some(
          branch =>
            'value' in branch &&
            typeof branch.value === 'string' &&
            branch.value.trim() &&
            (startsClass || /^\s/u.test(branch.value)) &&
            (endsClass || /\s$/u.test(branch.value))
        ))
    )
  })
}
