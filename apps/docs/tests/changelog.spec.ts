import { expect, test } from '@playwright/test'

test('package changelogs keep distinct anchors and safe links', async ({ page }) => {
  await page.goto('/docs/changelog')

  const packages = page.locator('.changelog-package')
  const packageLinks = page.getByRole('navigation', { name: 'Changelog packages' }).getByRole('link')

  await expect(packages).toHaveCount(await packageLinks.count())

  const invalidPackages = await packages.evaluateAll(sections =>
    sections
      .filter(section => {
        const identifiers = Array.from(section.querySelectorAll('.changelog-content [id]'), element => element.id)
        return (
          !section.querySelector('p.changelog-source-title') ||
          !section.querySelector('h3[id]') ||
          !section.querySelector('h4[id]') ||
          identifiers.some(identifier => !identifier.startsWith(`${section.id}-`)) ||
          new Set(identifiers).size !== identifiers.length
        )
      })
      .map(section => section.id)
  )

  expect(invalidPackages).toEqual([])

  const brokenLinks = await page
    .locator('main a[href^="#"]')
    .evaluateAll(links =>
      links.map(link => link.getAttribute('href')).filter(href => !document.getElementById(href?.slice(1) ?? ''))
    )

  expect(brokenLinks).toEqual([])

  await expect(page.getByRole('link', { name: 'CLI changelog' })).toHaveAttribute('href', '#astro-doctor-150')
  await expect(page.locator('.changelog-content a[href^="http"]:not([target="_blank"])')).toHaveCount(0)
})
