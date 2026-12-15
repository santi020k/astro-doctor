import type { RuleSeverity } from '../astro-rules.js'
import type { AstroDoctorRule } from '../types.js'

import noAstroComponentHydration from './no-astro-component-hydration.js'
import noBlockingScript from './no-blocking-script.js'
import noBrowserGlobalsInFrontmatter from './no-browser-globals-in-frontmatter.js'
import noClientLoadOveruse from './no-client-load-overuse.js'
import noCollectionRefetch from './no-collection-refetch.js'
import noConflictingImagePriority from './no-conflicting-image-priority.js'
import noDuplicateNavigationListeners from './no-duplicate-navigation-listeners.js'
import noFetchWaterfall from './no-fetch-waterfall.js'
import noHydrationInLoop from './no-hydration-in-loop.js'
import noMissingAlt from './no-missing-alt.js'
import noMissingLang from './no-missing-lang.js'
import noNonSerializableIslandProps from './no-non-serializable-island-props.js'
import noPrerenderMismatch from './no-prerender-mismatch.js'
import noProcessEnv from './no-process-env.js'
import noPublicSecretEnv from './no-public-secret-env.js'
import noSetHtml from './no-set-html.js'
import noUnprocessedScriptSurprises from './no-unprocessed-script-surprises.js'
import preferClassList from './prefer-class-list.js'
import preferContentCollections from './prefer-content-collections.js'
import requireImageDimensions from './require-image-dimensions.js'
import requireIslandFallback from './require-island-fallback.js'
import useAstroImage from './use-astro-image.js'

export const rules: Record<string, AstroDoctorRule> = {
  'no-astro-component-hydration': noAstroComponentHydration,
  'no-blocking-script': noBlockingScript,
  'no-browser-globals-in-frontmatter': noBrowserGlobalsInFrontmatter,
  'no-client-load-overuse': noClientLoadOveruse,
  'no-collection-refetch': noCollectionRefetch,
  'no-conflicting-image-priority': noConflictingImagePriority,
  'no-duplicate-navigation-listeners': noDuplicateNavigationListeners,
  'no-fetch-waterfall': noFetchWaterfall,
  'no-hydration-in-loop': noHydrationInLoop,
  'no-missing-alt': noMissingAlt,
  'no-missing-lang': noMissingLang,
  'no-non-serializable-island-props': noNonSerializableIslandProps,
  'no-prerender-mismatch': noPrerenderMismatch,
  'no-process-env': noProcessEnv,
  'no-public-secret-env': noPublicSecretEnv,
  'no-set-html': noSetHtml,
  'no-unprocessed-script-surprises': noUnprocessedScriptSurprises,
  'prefer-class-list': preferClassList,
  'prefer-content-collections': preferContentCollections,
  'require-image-dimensions': requireImageDimensions,
  'require-island-fallback': requireIslandFallback,
  'use-astro-image': useAstroImage
}

export const RECOMMENDED_RULES: Record<string, RuleSeverity> = {
  'astro-doctor/no-astro-component-hydration': 'warn',
  'astro-doctor/no-blocking-script': 'warn',
  'astro-doctor/no-browser-globals-in-frontmatter': 'warn',
  'astro-doctor/no-client-load-overuse': 'warn',
  'astro-doctor/no-collection-refetch': 'warn',
  'astro-doctor/no-conflicting-image-priority': 'warn',
  'astro-doctor/no-duplicate-navigation-listeners': 'warn',
  'astro-doctor/no-fetch-waterfall': 'warn',
  'astro-doctor/no-hydration-in-loop': 'warn',
  'astro-doctor/no-missing-alt': 'error',
  'astro-doctor/no-missing-lang': 'error',
  'astro-doctor/no-non-serializable-island-props': 'warn',
  'astro-doctor/no-prerender-mismatch': 'warn',
  'astro-doctor/no-process-env': 'warn',
  'astro-doctor/no-public-secret-env': 'warn',
  'astro-doctor/no-set-html': 'warn',
  'astro-doctor/no-unprocessed-script-surprises': 'warn',
  'astro-doctor/prefer-class-list': 'warn',
  'astro-doctor/prefer-content-collections': 'warn',
  'astro-doctor/require-image-dimensions': 'warn',
  'astro-doctor/require-island-fallback': 'warn',
  'astro-doctor/use-astro-image': 'warn'
}
