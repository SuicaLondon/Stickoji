import { CollectionAlbum } from '../components/collections/collection-album'
import { CollectionShelf } from '../components/collections/collection-shelf'
import { useRoute } from '../hooks/app/use-route'
import { useCollectionPages } from '../hooks/collections/use-collection-pages'

// The shelf of collections, or the one that the link names. A link to a collection that does not
// exist leads to the shelf.
export function CollectionsPage() {
  const { params } = useRoute()
  const catalog = useCollectionPages()
  const id = params.get('collection')
  const collection = catalog.collections.find((item) => item.id === id)
  if (collection)
    return <CollectionAlbum key={collection.id} collection={collection} catalog={catalog} />
  return <CollectionShelf catalog={catalog} />
}
