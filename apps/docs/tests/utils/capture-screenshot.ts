import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import type { Page } from '@playwright/test'

export const captureScreenshot = async (page: Page, filename: string): Promise<void> => {
  const directory = process.env.DOCS_CAPTURE_DIR

  if (!directory) return

  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, filename), fullPage: true })
}
