import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { MINIMUM_HEALTHY_CATEGORY_SCORE, MINIMUM_WARNING_CATEGORY_SCORE } from './constants'

const styles = readFileSync(join(__dirname, '../resources/sidebar.css'), 'utf8')
const script = readFileSync(join(__dirname, '../resources/sidebar.js'), 'utf8')

const categories = [
  ['performance', 'Performance', 'M14 2 4 14h7l-1 8 10-12h-7z'],
  ['accessibility', 'Accessibility', 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM3 8l9 2 9-2M12 10v4m-5 8 5-8 5 8'],
  ['security', 'Security', 'M12 2q4 3 8 3v7q0 6-8 10-8-4-8-10V5q4 0 8-3ZM9 12l2 2 4-4'],
  ['best-practices', 'Best practices', 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5']
]

export const buildSidebarHtml = (nonce: string): string => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Astro Doctor</title>
  <style nonce="${nonce}">${styles}</style>
</head>
<body>
  <svg width="0" height="0" aria-hidden="true" class="symbols">
    <symbol id="error" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9.5"/><path d="m9 9 6 6m0-6-6 6"/>
    </symbol>
    <symbol id="warning" viewBox="0 0 24 24">
      <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v5m0 3v.2"/>
    </symbol>
    <symbol id="pulse" viewBox="0 0 100 36">
      <path d="M1 18h29l5-7 7 14 9-23 9 32 7-16h32"/>
    </symbol>
    <symbol id="chevron" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></symbol>
  </svg>
  <main id="root" data-healthy="${MINIMUM_HEALTHY_CATEGORY_SCORE}" data-warning="${MINIMUM_WARNING_CATEGORY_SCORE}">
    <section id="state" role="status">
      <svg aria-hidden="true" class="pulse"><use href="#pulse"/></svg>
      <h1 id="state-title">Scanning workspace…</h1>
      <p id="state-description"></p>
    </section>
    <div id="report" hidden>
      <section class="overview" aria-label="Workspace health">
        <div class="health">
          <div class="dial">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="ticks" cx="50" cy="50" r="48" pathLength="100" stroke-dasharray=".35 1.65"/>
              <circle class="track" cx="50" cy="50" r="41"/>
              <circle id="arc" cx="50" cy="50" r="41" pathLength="100" transform="rotate(-90 50 50)"/>
            </svg>
            <strong id="score"></strong><span>out of 100</span>
          </div>
          <div class="summary">
            <div class="grade-line">
              <span id="grade"></span>
              <svg aria-hidden="true" class="pulse"><use href="#pulse"/></svg>
            </div>
            <h1>Health score</h1>
            <span id="scope" aria-live="polite"></span>
          </div>
        </div>
        <div class="counts">
          <div><svg class="icon danger" aria-hidden="true"><use href="#error"/></svg><span id="errors"></span></div>
          <div><svg class="icon warning" aria-hidden="true"><use href="#warning"/></svg><span id="warnings"></span></div>
        </div>
      </section>
      <details open>
        <summary>Category scores<svg class="icon" aria-hidden="true"><use href="#chevron"/></svg></summary>
        <div class="categories">
          ${categories
            .map(
              ([key, name, path]) => `
            <div class="category" data-category="${key}">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>
              <span>${name}</span>
              <svg class="meter" aria-hidden="true"><rect height="100%" rx="2"/></svg>
              <strong></strong>
            </div>`
            )
            .join('')}
        </div>
      </details>
      <section id="findings">
        <h2>Top issues <span id="issue-count"></span></h2>
        <div id="issues"></div>
      </section>
      <p id="clean"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5"/><path d="m8 12 3 3 5-6"/>
      </svg>No issues found</p>
    </div>
  </main>
  <template id="issue">
    <button type="button" class="issue">
      <svg class="icon severity" aria-hidden="true"><use/></svg>
      <span class="location"><strong></strong><span></span></span>
      <svg class="icon arrow" aria-hidden="true"><use href="#chevron"/></svg>
      <span class="message"></span>
      <span class="meta"><code></code><span></span></span>
    </button>
  </template>
  <script nonce="${nonce}">${script}</script>
</body>
</html>`
