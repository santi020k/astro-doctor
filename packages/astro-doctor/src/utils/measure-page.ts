export const measurePage = () => {
  const buffered = (type: string) => {
    const observer = new PerformanceObserver(() => undefined)

    observer.observe({ type, buffered: true })
    const entries = observer.takeRecords()

    observer.disconnect()

    return entries
  }

  const navigation = performance.getEntriesByType('navigation')[0]
  const ttfb = navigation instanceof PerformanceNavigationTiming ? navigation.responseStart : undefined
  const fcp = performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime
  const lcp = buffered('largest-contentful-paint').at(-1)?.startTime
  const longTasks = buffered('longtask')
  const shifts = buffered('layout-shift').flatMap(entry => {
    if ('hadRecentInput' in entry && entry.hadRecentInput) return []

    return 'value' in entry && typeof entry.value === 'number'
      ? [{ startTime: entry.startTime, value: entry.value }]
      : []
  })

  const scripts = performance
    .getEntriesByType('resource')
    .filter(
      (entry): entry is PerformanceResourceTiming =>
        entry instanceof PerformanceResourceTiming &&
        (entry.initiatorType === 'script' ||
          (entry.initiatorType === 'link' && /\.[cm]?js(?:[?#]|$)/iu.test(entry.name)))
    )

  const islands = Array.from(document.querySelectorAll('astro-island[component-url][client]'), island => {
    const component = URL.parse(island.getAttribute('component-url') ?? '', document.baseURI)

    return {
      component: component?.protocol === 'http:' || component?.protocol === 'https:' ? component.pathname : 'external',
      directive: island.getAttribute('client') ?? 'unknown',
      hydrated: !island.hasAttribute('ssr')
    }
  })

  return {
    ttfbMs: ttfb === undefined ? null : Math.round(ttfb),
    fcpMs: fcp === undefined ? null : Math.round(fcp),
    lcpMs: lcp === undefined ? null : Math.round(lcp),
    longTaskCount: longTasks.length,
    longTaskMs: Math.round(longTasks.reduce((sum, task) => sum + task.duration, 0)),
    scriptCount: scripts.length,
    scriptBytes: scripts.reduce((sum, script) => sum + script.encodedBodySize, 0),
    shifts,
    islands
  }
}
