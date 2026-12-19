import { maxCatalogNameLength } from '../catalog/names.js'
import type {
  AdminAction,
  AdminGrant,
  AdminMenu,
  CatalogAction,
  CollectionImpact,
  List,
  Detail,
  Rule,
} from '../contracts/telegram-admin.js'
import { createLibraryRepository } from '../repositories/library-store.js'
import { createAdminCatalogRepository } from '../repositories/telegram-admin-catalog.js'
import { createLibraryService } from './library.js'

const pageSize = 6
const createHint = 'To create a collection, send /newcollection NAME.'
const button = (text: string, action: AdminAction) => ({ text, action })
const home = button('Manage library', { kind: 'home' })
const missing: AdminMenu = { text: 'This item is no longer available.', rows: [[home]] }

function pageMenu(
  title: string,
  list: List,
  items: AdminMenu['rows'][number],
  back?: CatalogAction,
): AdminMenu {
  const page = list.page ?? 0
  const rows = items.slice(0, pageSize).map((item) => [item])
  const nav = []
  if (page > 0) nav.push(button('‹ Previous', { ...list, page: page - 1 }))
  if (items.length > pageSize) nav.push(button('Next ›', { ...list, page: page + 1 }))
  if (nav.length) rows.push(nav)
  rows.push(back ? [button('Back', back), home] : [home])
  let text = title
  if (nav.length) text += `\nPage ${page + 1}`
  if (!items.length) text += '\nNo items here yet.'
  return { text, rows }
}

function deletion(id: string, impact: CollectionImpact, final: boolean, page?: number): AdminMenu {
  const heading = final ? 'Final confirmation (2/2)' : 'Review deletion (1/2)'
  return {
    text: [
      heading,
      `Permanently delete “${impact.name}”?`,
      `Stickers currently in this collection · ${impact.stickers}`,
      impact.hasContext
        ? 'Saved collection context will be deleted.'
        : 'No saved collection context.',
      '\nRemoving this collection also removes these links and rules',
      `Subscriptions · ${impact.subscriptions}`,
      `Set links · ${impact.sets}`,
      `Sticker rules · ${impact.rules}`,
      `Character links · ${impact.characters}`,
      '\nAll sets, stickers, analyses, characters and other collections will remain.',
      'This cannot be undone.',
    ].join('\n'),
    rows: [
      [button('Cancel', { kind: 'collection', id, page })],
      [
        button(final ? 'Delete permanently' : 'Continue to final confirmation', {
          kind: final ? 'remove' : 'confirm-delete',
          id,
          page,
          impact,
        }),
      ],
    ],
  }
}

export function createAdminCatalog(db: Parameters<typeof createAdminCatalogRepository>[0]) {
  const catalog = createAdminCatalogRepository(db)

  async function list(action: List) {
    const offset = (action.page ?? 0) * pageSize
    const limit = pageSize + 1
    if (action.kind === 'collections') {
      const { target } = action
      const rows = await catalog.listCollections(offset, limit, target)
      const items = rows.map(({ id, name, linked, mode }) => {
        if (!target) return button(name, { kind: 'collection', id, page: action.page })
        const included = mode ? mode === 'include' : linked
        const label = included ? '✓ ' : ''
        return button(label + name, { ...target, collectionId: id, back: action })
      })
      const title = target ? 'Choose a collection. ✓ means included.' : 'Collections'
      return pageMenu(title + '\n' + createHint, action, items, target)
    }
    const { collectionId } = action
    let back: CatalogAction | undefined
    if (collectionId) back = { kind: 'collection', id: collectionId, page: action.collectionPage }
    if (action.kind === 'sets') {
      const rows = await catalog.listSets(offset, limit, collectionId)
      const items = rows.map(({ id, name, included }) => {
        let label = name
        if (collectionId && included) label = '✓ ' + name
        if (!collectionId && !included) label = 'Unlinked · ' + name
        return button(label, { kind: 'set', id, collectionId, back: action })
      })
      return pageMenu(
        collectionId ? 'Sticker sets · ✓ linked' : 'All sticker sets',
        action,
        items,
        back,
      )
    }
    if (action.setId) back = action.origin ?? { kind: 'set', id: action.setId, collectionId }
    const rows = await catalog.listStickers(offset, limit, {
      setId: action.setId,
      collectionId: action.setId || action.all ? undefined : collectionId,
    })
    const items = rows.map(({ id, format, analysis }, index) => {
      const label = analysis?.text || analysis?.description || format
      return button(
        `${offset + index + 1}. ${Array.from(label.replace(/\s+/g, ' ')).slice(0, 40).join('')} · ${id.slice(0, 8)}`,
        {
          kind: 'sticker',
          id,
          collectionId,
          back: action,
        },
      )
    })
    return pageMenu(action.all || !back ? 'All stickers' : 'Stickers', action, items, back)
  }

  async function collection(id: string, page?: number): Promise<AdminMenu> {
    const summary = await catalog.summary(id)
    if (!summary) return missing
    const location = { collectionId: id, collectionPage: page }
    return {
      text: [
        `Collection · ${summary.name}`,
        `Linked sets · ${summary.sets}\nStickers · ${summary.stickers}\nSticker rules · ${summary.rules}`,
      ].join('\n'),
      rows: [
        [
          button('Manage sets', { kind: 'sets', ...location }),
          button('Browse stickers', { kind: 'stickers', ...location }),
        ],
        [button('Add or exclude any sticker', { kind: 'stickers', ...location, all: true })],
        [button('Delete collection', { kind: 'delete', id, page })],
        [button('Back to collections', { kind: 'collections', page }), home],
      ],
    }
  }

  async function detail(action: Detail): Promise<AdminMenu> {
    const { kind, id, collectionId, back } = action
    const rows: AdminMenu['rows'] = []
    let text
    let stickerFileId
    if (kind === 'set') {
      const set = await catalog.set(id)
      if (!set) return missing
      text = `Sticker set · ${set.name}\nStickers · ${set.stickers}\nLinked collections · ${set.collections}`
      rows.push(
        [button('Browse stickers', { kind: 'stickers', setId: id, collectionId, origin: action })],
        [
          button('Analyze new', {
            kind: 'analyze',
            type: kind,
            id,
            reanalyze: false,
            origin: action,
          }),
          button('Reanalyze published', {
            kind: 'analyze',
            type: kind,
            id,
            reanalyze: true,
            origin: action,
          }),
        ],
        [button('Pending reviews', { kind: 'reviews', setId: id, origin: action })],
      )
    } else {
      const sticker = await catalog.sticker(id)
      if (!sticker) return missing
      stickerFileId = sticker.fileId ?? undefined
      const { analysis } = sticker
      text = `Sticker · ${id.slice(0, 8)} · ${sticker.format}\n`
      if (analysis)
        text += Array.from([analysis.text, analysis.description].filter(Boolean).join('\n'))
          .slice(0, 1500)
          .join('')
      else text += 'No published analysis.'
      if (!stickerFileId) text += '\nNo Telegram preview available.'
      rows.push([
        button(analysis ? 'Reanalyze' : 'Analyze', {
          kind: 'analyze',
          type: kind,
          id,
          reanalyze: !!analysis,
          origin: action,
        }),
      ])
      if (analysis)
        rows.push([button('Pending reviews', { kind: 'reviews', stickerId: id, origin: action })])
    }
    if (collectionId) {
      const current = await catalog.membership(collectionId, action)
      if (!current) return missing
      text += `\n\nCollection · ${current.name}`
      if (kind === 'set') {
        text += current.linked ? '\nLinked to this collection.' : '\nNot linked to this collection.'
        rows.unshift([
          button(current.linked ? 'Unlink set' : 'Link set', {
            kind: 'follow',
            target: action,
            collectionId,
            follow: !current.linked,
          }),
        ])
      } else {
        const inherited = current.linked ? 'included by set' : 'outside linked sets'
        text += `\nSticker rule · ${current.mode ?? 'default'} (default is ${inherited})`
        const rule = (label: string, mode: Rule) =>
          button(label, { kind: 'membership', target: action, collectionId, mode })
        rows.unshift([
          rule('Include', 'include'),
          rule('Exclude', 'exclude'),
          rule('Default', 'inherit'),
        ])
      }
    }
    // Reuse the picker when switching collections so the saved menu stays bounded.
    const picker: List =
      back?.kind === 'collections' ? back : { kind: 'collections', target: action }
    rows.push([button('Manage collections', picker)])
    rows.push(back ? [button('Back', back), home] : [home])
    return { text, rows, stickerFileId }
  }

  return async function handle(action: CatalogAction, grant?: AdminGrant): Promise<AdminMenu> {
    const library = createLibraryService(createLibraryRepository(db, grant))
    switch (action.kind) {
      case 'home':
        return {
          text: `Manage library\n${createHint}\nSend /import to add a sticker set.`,
          rows: [
            [
              button('Collections', { kind: 'collections' }),
              button('Sticker sets', { kind: 'sets' }),
            ],
            [
              button('All stickers', { kind: 'stickers' }),
              button('Pending reviews', { kind: 'reviews' }),
            ],
          ],
        }
      case 'new': {
        const name = action.name.trim()
        if (!name || name.length > maxCatalogNameLength || name.includes('\0'))
          return { text: `${createHint} Use 1–${maxCatalogNameLength} characters.`, rows: [[home]] }
        const created = await library.createCollection(name)
        const menu = await collection(created.id)
        return { ...menu, text: 'Collection created.\n' + menu.text }
      }
      case 'collections':
      case 'sets':
      case 'stickers':
        return list(action)
      case 'collection':
        return collection(action.id, action.page)
      case 'set':
      case 'sticker':
        return detail(action)
      case 'follow':
        await library.followSet({
          collectionId: action.collectionId,
          setId: action.target.id,
          follow: action.follow,
        })
        return detail(action.target)
      case 'membership':
        await library.setMembership({
          collectionId: action.collectionId,
          stickerId: action.target.id,
          mode: action.mode,
        })
        return detail(action.target)
      case 'delete': {
        const summary = await catalog.impact(action.id)
        return summary ? deletion(action.id, summary, false, action.page) : missing
      }
      case 'confirm-delete':
        return deletion(action.id, action.impact, true, action.page)
      case 'remove': {
        const result = await catalog.removeCollection(action.id, action.impact, grant)
        if (result === 'missing') return missing
        if (result === 'changed')
          return {
            text: 'The impact changed. Nothing was deleted. Review the collection again.',
            rows: [
              [
                button('Review collection', {
                  kind: 'collection',
                  id: action.id,
                  page: action.page,
                }),
              ],
            ],
          }
        return {
          text: `Deleted “${action.impact.name}”. All sticker sets, stickers and analyses remain.`,
          rows: [[home]],
        }
      }
    }
  }
}
