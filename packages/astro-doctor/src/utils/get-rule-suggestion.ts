import { diffChars } from 'diff'

import { MAX_RULE_SUGGESTION_EDITS } from '../constants.js'
import { getRuleCatalog } from '../rule-catalog.js'

export const getRuleSuggestion = (ruleId: string): string => {
  const qualifiedId = ruleId.includes('/') ? ruleId : `astro-doctor/${ruleId}`
  let closestRule: string | undefined
  let fewestEdits = MAX_RULE_SUGGESTION_EDITS

  for (const candidate of getRuleCatalog('all')) {
    if (Math.abs(candidate.ruleId.length - qualifiedId.length) > fewestEdits) continue

    const changes = diffChars(qualifiedId, candidate.ruleId, { maxEditLength: fewestEdits, ignoreCase: true })

    if (!changes) continue

    const edits = changes.reduce((total, change) => total + (change.added || change.removed ? change.count : 0), 0)

    if (edits < fewestEdits || closestRule === undefined) {
      closestRule = candidate.ruleId
      fewestEdits = edits
    }
  }

  return closestRule === undefined ? '' : ` Did you mean "${closestRule}"?`
}
