export const parseWebUrl = (value: string): URL | undefined => {
  if (!/^https?:\/\//iu.test(value)) return undefined
  const url = URL.parse(value)
  return url && !url.username && !url.password ? url : undefined
}
