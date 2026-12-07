import { useColorScheme } from 'react-native'

const light = {
  background: '#f7f8f5',
  surface: '#ffffff',
  surfaceRaised: '#edf2f1',
  conversation: '#e6f3f0',
  foreground: '#10282b',
  textSecondary: '#526366',
  border: '#879b9b',
  accent: '#0f766e',
  accentSubtle: '#e3f3ef',
  accentForeground: '#ffffff',
  warning: '#854d0e',
  warningSubtle: '#fff5da',
  danger: '#b91c1c',
  dangerSubtle: '#fff1f2',
  navigation: '#10282b',
  navigationForeground: '#f2fcfa',
  presenceOnline: '#15803d',
  presenceAway: '#a16207',
  presenceOffline: '#62676b',
  presenceBusy: '#d32f2f',
  presenceDnd: '#a61b2b',
  overlay: 'rgba(0,0,0,0.45)',
}

export type Palette = typeof light

const dark: Palette = {
  background: '#0d191c',
  surface: '#14262a',
  surfaceRaised: '#20363a',
  conversation: '#0b2324',
  foreground: '#edf7f5',
  textSecondary: '#b1c2c2',
  border: '#668889',
  accent: '#2dd4bf',
  accentSubtle: '#123c39',
  accentForeground: '#062e2a',
  warning: '#fcd34d',
  warningSubtle: '#3c3015',
  danger: '#fda4af',
  dangerSubtle: '#451c27',
  navigation: '#0b1c1e',
  navigationForeground: '#f2fcfa',
  presenceOnline: '#4ade80',
  presenceAway: '#fbbf24',
  presenceOffline: '#a3abb0',
  presenceBusy: '#f05252',
  presenceDnd: '#e5484d',
  overlay: 'rgba(0,0,0,0.6)',
}

export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light
}

export function useIsDark() {
  return useColorScheme() === 'dark'
}
