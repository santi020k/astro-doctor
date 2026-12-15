import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { ALL_RULES } from '../src/data/rules'

import {
  DOCS_DESKTOP_WIDTH_PX,
  DOCS_LAYOUT_TOLERANCE_PX,
  DOCS_MOBILE_WIDTH_PX,
  DOCS_NARROW_WIDTH_PX,
  DOCS_NAVIGATION_WIDTH_PX,
  DOCS_TABLET_WIDTH_PX,
  DOCS_TEXT_ZOOM_PERCENT,
  DOCS_VIEWPORT_HEIGHT_PX
} from './constants'

const routes = [
  '/',
  '/docs',
  '/docs/installation',
  '/docs/quick-start',
  '/docs/cli',
  '/docs/configuration',
  '/docs/eslint-plugin',
  '/docs/github-action',
  '/docs/agent-skills',
  '/docs/editor-integration',
  '/docs/vscode-extension',
  '/docs/changelog',
  '/docs/rules',
  '/404',
  ...ALL_RULES.map(rule => `/docs/rules/${rule.slug}`)
]

for (const width of [DOCS_MOBILE_WIDTH_PX, DOCS_DESKTOP_WIDTH_PX]) {
  for (const theme of ['light', 'dark']) {
    test(`all routes are readable and accessible at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: DOCS_VIEWPORT_HEIGHT_PX })

      await page.emulateMedia({ reducedMotion: 'reduce' })

      await page.addInitScript(selectedTheme => {
        localStorage.setItem('theme', selectedTheme)
      }, theme)

      const browserErrors: string[] = []

      page.on('pageerror', error => browserErrors.push(error.message))

      for (const route of routes) {
        await test.step(route, async () => {
          const response = await page.goto(route)

          expect(response?.status()).toBe(200)

          await expect(page).toHaveTitle(/Astro Doctor$/u)

          await expect(page.locator('main h1')).toHaveCount(1)

          await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

          await expect(page.locator('main')).toBeVisible()

          const layout = await page.evaluate(() => ({
            viewport: document.documentElement.clientWidth,
            content: document.documentElement.scrollWidth
          }))

          expect(layout.content).toBeLessThanOrEqual(layout.viewport + DOCS_LAYOUT_TOLERANCE_PX)

          const accessibility = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze()

          expect(accessibility.violations).toEqual([])

          const unsafeLinks = await page.locator('a[target="_blank"]').evaluateAll(links =>
            links
              .filter(link => {
                const relationship = link.getAttribute('rel')?.split(/\s/u)

                return !relationship?.includes('noopener') || !relationship.includes('noreferrer')
              })
              .map(link => link.getAttribute('href'))
          )

          expect(unsafeLinks).toEqual([])

          const captureDirectory = process.env.DOCS_CAPTURE_DIR

          if (captureDirectory) {
            await mkdir(captureDirectory, { recursive: true })

            await page.screenshot({
              path: join(
                captureDirectory,
                `after-${route.replaceAll('/', '-').replace(/^-+/u, '') || 'home'}-${width}-${theme}.png`
              ),
              fullPage: true
            })
          }
        })
      }

      expect(browserErrors).toEqual([])
    })
  }
}

test('theme, tabs, and copy continue working across client navigation', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])

  await page.emulateMedia({ reducedMotion: 'reduce' })

  await page.addInitScript(() => {
    localStorage.setItem('theme', 'light')
  })

  await page.goto('/')

  await page.evaluate(() => {
    document.addEventListener('astro:after-swap', () => {
      document.documentElement.dataset.testNavigation = 'retained'
    })
  })

  await page.getByRole('button', { name: 'Dark color theme', exact: true }).click()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await expect(page.getByRole('button', { name: 'Dark color theme', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )

  await page.locator('main').getByRole('link', { name: 'Run your first scan', exact: true }).click()

  await expect(page).toHaveURL(/\/docs\/quick-start\/?$/u)

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await expect(page.getByRole('button', { name: 'Dark color theme', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )

  await expect(page.locator('html')).toHaveAttribute('data-test-navigation', 'retained')

  await page.getByRole('tab', { name: 'npm', exact: true }).first().click()

  await expect(page.getByRole('tab', { name: 'npm', exact: true }).first()).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('tab', { name: 'npm', exact: true }).first().press('ArrowRight')

  await expect(page.getByRole('tab', { name: 'yarn', exact: true }).first()).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('tab', { name: 'pnpm', exact: true }).first().click()

  const activePanel = page.getByRole('tabpanel').filter({ visible: true }).first()

  await activePanel.getByRole('button', { name: /copy/iu }).click()

  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('pnpm')

  await page.getByRole('button', { name: 'Dark color theme', exact: true }).click()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.goBack()

  await expect(page.locator('main h1')).toContainText('Take the pulse')

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.reload()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('the sample scan previews fixes and links to the corresponding rules', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])

  await page.goto('/')

  await page.getByRole('button', { name: 'Copy scan command' }).click()

  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('pnpm dlx @santi020k/astro-doctor@latest')

  const scan = page.getByRole('region', { name: 'Example scan' })
  const preview = scan.getByRole('switch', { name: 'Preview fixes' })

  await expect(scan.getByText('88', { exact: true })).toBeVisible()

  await expect(scan.getByRole('link', { name: /no-missing-alt/u })).toHaveAttribute(
    'href',
    '/docs/rules/no-missing-alt'
  )

  await preview.press('Space')

  await expect(scan.getByText('100', { exact: true })).toBeVisible()

  await expect(scan.getByText('No issues')).toBeVisible()

  await scan.getByRole('link', { name: /Added image alt text/u }).click()

  await expect(page.locator('main h1')).toHaveText('no-missing-alt')

  await page.getByRole('button', { name: 'Copy rule ID' }).click()

  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('astro-doctor/no-missing-alt')
})

test('search opens from the keyboard and works across page swaps', async ({ page }) => {
  await page.goto('/')

  const trigger = page.getByRole('button', { name: 'Search docs' })
  const dialog = page.getByRole('dialog', { name: 'Search docs' })
  const field = dialog.getByRole('searchbox')

  await expect(trigger).toBeVisible()

  await page.keyboard.press('Control+k')

  await expect(field).toBeFocused()

  await field.fill('missing alt')

  const result = dialog.getByRole('link', { name: /no-missing-alt/u })

  await expect(result).toBeVisible()

  await expect(dialog).toHaveCSS('opacity', '1')

  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()

  expect(accessibility.violations).toEqual([])

  await field.press('ArrowDown')

  await expect(result).toBeFocused()

  await result.press('Enter')

  await expect(page.locator('main h1')).toHaveText('no-missing-alt')

  await page.setViewportSize({ width: DOCS_MOBILE_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await trigger.click()

  await field.fill('quick start')

  await expect(dialog.getByRole('link').first()).toContainText('Quick Start')

  await field.press('Escape')

  await expect(dialog).toBeHidden()

  await expect(trigger).toBeFocused()
})

test('the rules filter supports multiple words, empty results and clearing', async ({ page }) => {
  await page.goto('/docs/rules')

  const catalog = page.locator('main article')
  const checks = catalog.locator('[data-rule-group]')
  const filter = catalog.getByRole('searchbox', { name: 'Filter rules and project audits' })

  await filter.fill('client load')

  await expect(checks.getByRole('link', { name: /no-client-load-overuse/u })).toBeVisible()

  await expect(checks.getByRole('link', { name: /no-missing-alt/u })).toBeHidden()

  await filter.fill('unknown rule number')

  await expect(catalog.getByRole('status')).toContainText('No matches')

  await expect(catalog.getByRole('heading', { name: /Performance/u })).toBeHidden()

  await filter.clear()

  await expect(checks.getByRole('link', { name: /no-missing-alt/u })).toBeVisible()
})

test('mobile navigation opens before the optional dialog controller loads', async ({ page }) => {
  await page.setViewportSize({ width: DOCS_MOBILE_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await page.route(/\/dialogs\.[^/]+\.js$/u, route => route.abort())

  await page.goto('/')

  const trigger = page.getByRole('button', { name: 'Open navigation', exact: true })
  const panel = page.getByRole('dialog', { name: 'Explore the docs.' })

  await expect(trigger).not.toHaveAttribute('data-ui-bound', 'true')

  await trigger.click()

  await expect(panel).toBeVisible()

  await page.getByRole('button', { name: 'Close navigation', exact: true }).click()

  await expect(panel).toBeHidden()
})

test('mobile navigation traps focus, closes safely, and opens after page swaps', async ({ page }) => {
  await page.setViewportSize({ width: DOCS_MOBILE_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await page.goto('/')

  const trigger = page.getByRole('button', { name: 'Open navigation', exact: true })
  const panel = page.getByRole('dialog', { name: 'Explore the docs.' })

  await trigger.click()

  await expect(panel).toBeVisible()

  await page.getByRole('button', { name: 'Close navigation', exact: true }).focus()

  await page.keyboard.press('Shift+Tab')

  await expect(panel).toBeFocused()

  await page.keyboard.press('Tab')

  await expect(page.getByRole('button', { name: 'Close navigation', exact: true })).toBeFocused()

  await page.keyboard.press('Escape')

  await expect(panel).toBeHidden()

  await expect(trigger).toBeFocused()

  await trigger.click()

  await panel.getByRole('link', { name: 'Configuration', exact: true }).click()

  await expect(page).toHaveURL(/\/docs\/configuration\/?$/u)

  await expect(panel).toBeHidden()

  await trigger.click()

  await expect(panel).toBeVisible()

  await page.setViewportSize({ width: DOCS_DESKTOP_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await expect(panel).toBeHidden()

  await expect(page.getByRole('navigation', { name: 'Primary', exact: true })).toBeVisible()
})

test('tablet navigation switches to one desktop navigation at the breakpoint', async ({ page }) => {
  await page.setViewportSize({ width: DOCS_TABLET_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await page.goto('/docs/cli')

  const navigation = page.getByRole('navigation', { name: 'Primary', exact: true })
  const trigger = page.getByRole('button', { name: 'Open navigation', exact: true })

  await expect(navigation).toBeHidden()

  await expect(trigger).toBeVisible()

  await trigger.click()

  await expect(page.getByRole('dialog', { name: 'Explore the docs.' })).toBeVisible()

  await page.setViewportSize({ width: DOCS_NAVIGATION_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await expect(page.getByRole('dialog', { name: 'Explore the docs.' })).toBeHidden()

  await expect(trigger).toBeHidden()

  await expect(navigation).toBeVisible()

  await expect(navigation.getByRole('link', { name: 'CLI', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('narrow and enlarged text layouts stay within the viewport', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })

  for (const width of [DOCS_NARROW_WIDTH_PX, DOCS_DESKTOP_WIDTH_PX]) {
    await page.setViewportSize({ width, height: DOCS_VIEWPORT_HEIGHT_PX })

    for (const route of ['/', '/docs/cli', '/docs/rules/no-unprocessed-script-surprises']) {
      await page.goto(route)

      await page.evaluate(zoom => {
        document.documentElement.style.fontSize = zoom
      }, DOCS_TEXT_ZOOM_PERCENT)

      const overflow = await page.evaluate(() => {
        const documentRoot = document.documentElement

        return documentRoot.scrollWidth - documentRoot.clientWidth
      })

      expect(overflow).toBeLessThanOrEqual(DOCS_LAYOUT_TOLERANCE_PX)

      const contentBounds = await page
        .locator(
          '.site-header-brand, .site-header-actions :is(a, button):visible, main h1, main [data-slot=button-link]:visible'
        )
        .evaluateAll(elements =>
          elements.map(element => ({
            label: element.getAttribute('aria-label') ?? element.textContent,
            left: element.getBoundingClientRect().left,
            right: element.getBoundingClientRect().right
          }))
        )

      for (const bounds of contentBounds) {
        expect(bounds.left, `${bounds.label} starts inside the viewport`).toBeGreaterThanOrEqual(
          -DOCS_LAYOUT_TOLERANCE_PX
        )

        expect(bounds.right, `${bounds.label} ends inside the viewport`).toBeLessThanOrEqual(
          width + DOCS_LAYOUT_TOLERANCE_PX
        )
      }

      const captureDirectory = process.env.DOCS_CAPTURE_DIR

      if (captureDirectory) {
        await mkdir(captureDirectory, { recursive: true })

        await page.screenshot({
          path: join(
            captureDirectory,
            `enlarged-${route.replaceAll('/', '-').replace(/^-+/u, '') || 'home'}-${width}.png`
          ),
          fullPage: true
        })
      }
    }
  }
})

test('content remains readable without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: DOCS_MOBILE_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX }
  })

  const page = await context.newPage()

  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Where to run Astro Doctor' })).toBeVisible()

  await page.getByRole('switch', { name: 'Preview fixes' }).check()

  await expect(page.getByText('No issues')).toBeVisible()

  await expect(page.getByRole('navigation', { name: 'Primary', exact: true })).toBeVisible()

  await expect(page.getByRole('button', { name: 'Open navigation', exact: true })).toBeHidden()

  await page.locator('main').getByRole('link', { name: 'Run your first scan', exact: true }).click()

  await expect(page.locator('main h1')).toContainText('Quick start')

  await context.close()
})

test('page navigation keeps directional links usable on desktop and mobile', async ({ page }) => {
  await page.setViewportSize({ width: DOCS_DESKTOP_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await page.goto('/docs/cli')

  const navigation = page.getByRole('navigation', { name: 'Previous and next pages', exact: true })
  const previous = navigation.getByRole('link', { name: 'Previous ESLint Plugin' })
  const next = navigation.getByRole('link', { name: 'Next GitHub Action' })

  await expect(previous).toHaveAttribute('href', '/docs/eslint-plugin')

  await expect(next).toHaveAttribute('href', '/docs/github-action')

  await expect(next).toHaveCSS('text-align', 'right')

  const desktopPrevious = await previous.boundingBox()
  const desktopNext = await next.boundingBox()

  expect(desktopPrevious?.y).toBe(desktopNext?.y)

  await page.setViewportSize({ width: DOCS_MOBILE_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await next.scrollIntoViewIfNeeded()

  const mobilePrevious = await previous.boundingBox()
  const mobileNext = await next.boundingBox()

  expect(mobilePrevious).not.toBeNull()

  expect(mobileNext).not.toBeNull()

  if (mobilePrevious && mobileNext) {
    expect(mobileNext.y).toBeGreaterThan(mobilePrevious.y + mobilePrevious.height)
  }

  await next.focus()

  await page.keyboard.press('Enter')

  await expect(page).toHaveURL(/\/docs\/github-action\/?$/u)

  await page.goto('/docs')

  await expect(navigation.getByRole('link')).toHaveCount(1)

  await expect(navigation.getByRole('link', { name: 'Next Installation' })).toHaveAttribute(
    'href',
    '/docs/installation'
  )
})

test('wide reference tables can be scrolled with a keyboard', async ({ page }) => {
  await page.setViewportSize({ width: DOCS_MOBILE_WIDTH_PX, height: DOCS_VIEWPORT_HEIGHT_PX })

  await page.goto('/docs/cli')

  const options = page.getByRole('region', { name: 'CLI options', exact: true })

  await expect(options.locator('table')).toHaveCSS('display', 'table')

  await expect(options.locator('table')).toHaveCSS('overflow-x', 'visible')

  await expect.poll(() => options.evaluate(element => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0)

  await options.focus()

  await page.keyboard.press('ArrowRight')

  await expect.poll(() => options.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
})

test('reduced motion keeps every revealed section immediately available', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })

  await page.goto('/')

  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto')

  const revealedSections = page.locator('[data-ui-scroll-reveal]')

  await expect(revealedSections.first()).toBeVisible()

  expect(
    await revealedSections.evaluateAll(elements => elements.every(element => getComputedStyle(element).opacity === '1'))
  ).toBe(true)

  expect(await page.evaluate(() => document.getAnimations().some(animation => animation.playState === 'running'))).toBe(
    false
  )
})
