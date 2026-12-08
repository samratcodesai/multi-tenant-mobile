export function parseSetupToken(input: string): string | null {
  const value = input.trim()
  if (!value) return null

  const match = value.match(/[?&]token=([^&#]*)/i)
  if (match) {
    try {
      const token = decodeURIComponent(match[1].replace(/\+/g, ' '))
      return token.length > 0 && token.length <= 4096 ? token : null
    } catch {
      return null
    }
  }

  if (value.includes('://') || value.length > 4096) return null
  return value
}
