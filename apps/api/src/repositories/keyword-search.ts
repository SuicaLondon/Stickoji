import { sql, type SQLWrapper } from 'drizzle-orm'

// Index only phrases, never locale names or JSON syntax. Older revisions yield an empty array.
export function keywordTerms(data: SQLWrapper) {
  return sql<string[]>`array(
    select lower(phrase)
    from jsonb_each(${data}->'keywords') as locale
    cross join jsonb_array_elements_text(locale.value) as entries(phrase)
  )`
}

export function manualTerms(tags: SQLWrapper) {
  return sql<string[]>`array(
    select lower(trim(normalize(tag, NFKC))) from unnest(${tags}) as t(tag)
  )`
}

export function analysisDetails(data: SQLWrapper) {
  return sql<string | null>`(select string_agg(value, ' ') from jsonb_array_elements_text(
    coalesce(${data}->'characters', '[]') || coalesce(${data}->'actions', '[]') ||
    coalesce(${data}->'emotions', '[]') || coalesce(${data}->'intent', '[]') ||
    coalesce(${data}->'tags', '[]')
  ))`
}
