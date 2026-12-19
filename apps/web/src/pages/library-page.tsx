import { ImagePlus } from 'lucide-react'
import { canEditCatalog, canImportTelegram } from '../dashboard'
import { StickerInspector } from '../components/inspector/sticker-inspector'
import { LibraryFilters } from '../components/library/library-filters'
import { LibraryResults } from '../components/library/library-results'
import { Button } from '../components/ui/button'
import { Hint } from '../components/ui/hint'
import { PageHeader } from '../components/ui/page-header'
import { RetryNotice } from '../components/ui/retry-notice'
import { SearchField } from '../components/ui/search-field'
import { useI18n } from '../hooks/app/use-i18n'
import { useRoute } from '../hooks/app/use-route'
import { useLibrary } from '../hooks/library/use-library'
import { cn } from '../utils/shared/cn'

export function LibraryPage() {
  const { messages } = useI18n()
  const { navigate } = useRoute()
  const m = messages.library
  const library = useLibrary()
  const { stickers, membership, selected, covered } = library
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div inert={covered}>
        <PageHeader title={m.title}>
          <SearchField
            type="search"
            label={m.filter}
            value={library.text}
            onValueChange={library.setText}
            className="w-80 max-md:w-full"
          />
          {canImportTelegram && (
            <Button variant="primary" onClick={() => navigate('import')}>
              <ImagePlus aria-hidden className="size-4" />
              {m.importAction}
            </Button>
          )}
        </PageHeader>
      </div>
      <div className={cn('grid min-h-0 flex-1', selected && 'xl:grid-cols-inspector')}>
        <div
          inert={covered}
          className="relative flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-5 lg:px-8 lg:pb-8"
        >
          {membership.known && (
            <LibraryFilters
              stickers={library.all}
              collections={membership.collections}
              context={library.context}
              value={library.filter}
              onChange={library.setFilter}
            />
          )}
          {canEditCatalog && library.filter === 'unidentified' && <Hint>{m.unidentifiedHint}</Hint>}
          {library.all.length > 0 && selected === undefined && (
            <Hint tone="faint" className="max-xl:hidden">
              {m.selectHint}
            </Hint>
          )}
          {stickers.isError && <RetryNotice query={stickers} />}
          {membership.failed && <RetryNotice query={membership.failed} />}
          {library.charactersFailed && (
            <RetryNotice query={library.charactersFailed}>{m.charactersFailed}</RetryNotice>
          )}
          <LibraryResults
            status={stickers.status}
            total={library.all.length}
            visible={library.visible.length}
            groups={library.groups}
            pageOf={library.pageOf}
            membershipFailed={membership.failed !== undefined}
            characters={library.characters}
            tiles={{
              analysis: library.analysis,
              analyses: library.context.analyses,
              selectedId: selected?.id,
              onSelect: library.select,
            }}
          />
        </div>
        {selected && (
          <StickerInspector sticker={selected} job={library.selectedJob} onClose={library.close} />
        )}
      </div>
    </div>
  )
}
