export interface HistoryPage {
  nextCursor: string | null
  loading: boolean
  loaded: boolean
  error: string | null
}

export const emptyPage: HistoryPage = { nextCursor: null, loading: false, loaded: false, error: null }
