import type { LumenIconName } from '@santi020k/lumen-core'

interface HomeFeature {
  readonly title: string
  readonly description: string
  readonly icon: LumenIconName
  readonly href: string
}

interface HomeGrade {
  readonly label: string
  readonly range: string
  readonly description: string
  readonly tone: string
}

export const HOME_FEATURES: readonly HomeFeature[] = [
  {
    title: 'In your terminal',
    description: 'Scan locally and export results as JSON or SARIF.',
    icon: 'terminal',
    href: '/docs/cli'
  },
  {
    title: 'In your editor',
    description: 'See issues and quick fixes as you write Astro components.',
    icon: 'code-xml',
    href: '/docs/editor-integration'
  },
  {
    title: 'In pull requests',
    description: 'Flag new issues on GitHub before they reach your main branch.',
    icon: 'git-pull-request',
    href: '/docs/github-action'
  },
  {
    title: 'With your agent',
    description: 'Give your coding agent Astro rules and examples to follow.',
    icon: 'sparkles',
    href: '/docs/agent-skills'
  }
]

export const HOME_GRADES: readonly HomeGrade[] = [
  { label: 'S', range: '100', description: 'Zero diagnostics', tone: 'grade-s' },
  { label: 'A', range: '90–99', description: 'Excellent', tone: 'grade-a' },
  { label: 'B', range: '75–89', description: 'Good', tone: 'grade-b' },
  { label: 'C', range: '60–74', description: 'Fair', tone: 'grade-c' },
  { label: 'D', range: '40–59', description: 'Needs attention', tone: 'grade-d' },
  { label: 'F', range: '0–39', description: 'Critical', tone: 'grade-f' }
]

export const HOME_RULE_SLUGS: readonly string[] = [
  'no-client-load-overuse',
  'no-missing-alt',
  'no-set-html',
  'prefer-content-collections'
]
