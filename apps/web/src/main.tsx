import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app'
import { I18nProvider } from './components/shell/i18n-provider'
import { trackHistory } from './hooks/app/use-unsaved'
import './styles.css'

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: true },
    // A change goes out at once or fails. Waiting for the connection would send it later, unasked,
    // even after its edits were discarded or when it costs money.
    mutations: { retry: 0, networkMode: 'always' },
  },
})

trackHistory()

const root = document.getElementById('root')
if (root === null) throw new Error('index.html has no #root element.')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <I18nProvider>
        <App />
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
)
