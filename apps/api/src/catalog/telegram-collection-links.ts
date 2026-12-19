export const collectionStart = {
  browse: 'browse_collections',
  help: 'inline_help',
  search: 'search_stickers',
  subscriptions: 'my_subscriptions',
  subscribePrefix: 'sub_',
  retryPrefix: 'retry_',
}

export const subscriptionParameter = (id: string) => `${collectionStart.subscribePrefix}${id}`
