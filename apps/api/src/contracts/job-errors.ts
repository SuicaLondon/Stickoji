// New job errors stay private until they are safe to show to catalog admins.
export const operationalErrors = {
  delivery: 'Queue delivery failed. Retry this job.',
  rateLimit: 'Rate limit persisted. Retry later.',
  scheduled: 'Rate limited. Retry scheduled.',
  download: 'Sticker download or verification failed.',
  input: 'Unable to prepare analysis input.',
  provider: 'Provider request or validation failed.',
}
