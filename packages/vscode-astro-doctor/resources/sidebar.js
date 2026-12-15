const vscode = globalThis.acquireVsCodeApi()
const byId = id => document.getElementById(id)
const state = byId('state')
const report = byId('report')
const scope = byId('scope')
const issues = byId('issues')
const categories = document.querySelectorAll('.category')
const categoryNames = new Map(
  Array.from(categories, category => [category.dataset.category, category.querySelector('span').textContent])
)

const thresholds = byId('root').dataset
const scoreTone = score => {
  if (score >= Number(thresholds.healthy)) return 'success'

  return score >= Number(thresholds.warning) ? 'warning' : 'danger'
}

const countLabel = (count, label) => `${count} ${label}${count === 1 ? '' : 's'}`

const renderIssue = (issue, index) => {
  const button = byId('issue').content.firstElementChild.cloneNode(true)
  const filename = issue.filePath.split(/[\\/]/u).pop()
  const location = `:${issue.line}:${issue.column}`
  const rule = issue.ruleId.replace(/^astro-doctor\//u, '')
  const category = categoryNames.get(issue.category) ?? issue.category
  const severity = issue.severity === 'error' ? 'error' : 'warning'

  button.querySelector('.severity').classList.add(severity === 'error' ? 'danger' : 'warning')
  button.querySelector('use').setAttribute('href', `#${severity}`)
  button.querySelector('.location strong').textContent = filename
  button.querySelector('.location span').textContent = location
  button.querySelector('.message').textContent = issue.message
  button.querySelector('code').textContent = rule
  button.querySelector('.meta span').textContent = category
  button.title = `Open ${issue.filePath}${location}\n${issue.message}`
  button.setAttribute('aria-label', `Open ${filename}${location}, ${severity}. ${issue.message} ${rule}, ${category}`)
  button.addEventListener('click', () => vscode.postMessage({ type: 'openFile', index }))

  return button
}

const showState = (title, description, type) => {
  report.hidden = true
  state.hidden = false
  state.dataset.type = type
  byId('state-title').textContent = title
  byId('state-description').textContent = description
}

const renderReport = ({ data, topIssues }) => {
  const { score, scoreLabel, fileCount, scoreBreakdown, errorCount, warningCount } = data
  if (fileCount === 0) {
    showState('No Astro files found', 'Open a workspace with .astro files to see its health report.', 'empty')
    return
  }

  state.hidden = true
  report.hidden = false
  report.dataset.tone = scoreTone(score)
  byId('arc').setAttribute('stroke-dasharray', `${score} 100`)
  byId('score').textContent = score
  byId('grade').textContent = `Grade ${scoreLabel}`
  scope.textContent = `${countLabel(fileCount, 'file')} scanned`

  for (const [name, count] of [
    ['error', errorCount],
    ['warning', warningCount]
  ]) {
    const label = byId(`${name}s`)
    label.textContent = countLabel(count, name)
    label.parentElement.classList.toggle('zero', count === 0)
  }

  for (const category of categories) {
    const value = scoreBreakdown[category.dataset.category]
    const tone = scoreTone(value)
    category.querySelector('.meter').setAttribute('class', `meter ${tone}`)
    category.querySelector('rect').setAttribute('width', `${value}%`)
    category.querySelector('strong').textContent = value
  }

  const total = errorCount + warningCount
  const visibleIssues = topIssues.slice(0, total)
  const focusedIndex = [...issues.children].indexOf(document.activeElement)

  byId('clean').hidden = total > 0
  byId('findings').hidden = visibleIssues.length === 0
  byId('issue-count').textContent = total > visibleIssues.length ? `${visibleIssues.length} of ${total}` : total
  issues.replaceChildren(...visibleIssues.map(renderIssue))
  issues.children[focusedIndex]?.focus({ preventScroll: true })
}

window.addEventListener('message', ({ data }) => {
  const loading = data.type === 'loading'

  report.setAttribute('aria-busy', String(loading))
  if (loading) {
    if (report.hidden) showState('Scanning workspace…', '', 'loading')
    else scope.textContent = 'Scanning…'
  } else if (data.type === 'update') {
    renderReport(data)
  } else if (data.type === 'error' || data.type === 'disabled') {
    showState(data.type === 'disabled' ? 'Astro Doctor is off' : 'Scan unavailable', data.message, data.type)
  }
})

vscode.postMessage({ type: 'ready' })
