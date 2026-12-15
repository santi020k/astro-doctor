import { expect, test } from '@playwright/test'

import { getGithubWorkflow } from '../../../packages/astro-doctor/src/utils/get-github-workflow'
import extension from '../../../packages/vscode-astro-doctor/package.json' with { type: 'json' }

for (const route of ['/docs/quick-start', '/docs/github-action']) {
  test(`${route} shows the same pull request workflow as the CLI`, async ({ page }) => {
    await page.goto(route)
    const workflow = page.locator('main pre code').filter({ hasText: 'name: Astro Doctor' })
    await expect(workflow).toHaveCount(1)
    expect((await workflow.textContent())?.trim()).toBe(getGithubWorkflow().trim())
  })
}

test('the editor reference lists each contributed setting', async ({ page }) => {
  await page.goto('/docs/vscode-extension')
  const table = page.getByRole('region', { name: 'VS Code extension settings' })
  const settings = await table.locator('tbody tr td:first-child code').allTextContents()
  expect(settings.sort()).toEqual(Object.keys(extension.contributes.configuration.properties).sort())
})
