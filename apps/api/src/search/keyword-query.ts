import type { SearchCharacter } from './characters.js'

const chinese = new Intl.Segmenter('zh', { granularity: 'word' })
const japanese = new Intl.Segmenter('ja', { granularity: 'word' })
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const compound = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u30fc]{3,}$/u
const connector = /^[\u7684\u5728\u306e\u3067\u3092\u3068\u306b\u304c]$/u

const color =
  /^[\u9ec3\u9ec4\u7d05\u7ea2\u85cd\u84dd\u7da0\u7eff\u767d\u9ed1\u7d2b\u7070]\u8272?\u7684?$/u
const hanNoun = /^\p{Script=Han}{2,}$/u

// Only drop the polite prefix for activities where the meaning stays the same.
const politeActivity =
  /^\u304a(\u663c\u5bdd|\u6563\u6b69|\u4ed5\u4e8b|\u6383\u9664|\u8cb7\u3044\u7269)$/u

// The recipient is optional in a short expression of thanks.
const politeThanks = /^(\u8b1d\u8b1d|\u8c22\u8c22)[\u4f60\u60a8]$/u

// Locale data for profile species. Names and costume aliases belong to the catalog.
const speciesAliases = new Map([
  ['\u4f01\u9d5d', 'penguin'],
  ['\u4f01\u9e45', 'penguin'],
  ['\u30da\u30f3\u30ae\u30f3', 'penguin'],
  ['\u8c93', 'cat'],
  ['\u8c93\u54aa', 'cat'],
  ['\u732b', 'cat'],
  ['\u732b\u54aa', 'cat'],
  ['\u5c0f\u8c93', 'cat'],
  ['\u5c0f\u732b', 'cat'],
  ['\u306d\u3053', 'cat'],
  ['\u30cd\u30b3', 'cat'],
  ['\u5317\u6975\u718a', 'polar bear'],
  ['\u5317\u6781\u718a', 'polar bear'],
  ['\u30db\u30c3\u30ad\u30e7\u30af\u30b0\u30de', 'polar bear'],
])

type Component = { term: string; pattern?: string }

// Group adjacent single characters. Keep short expressions literal unless a
// recognized subject is followed by another independently searchable word.
function components(term: string): Component[] {
  if (!compound.test(term) || speciesAliases.has(term)) return [{ term }]
  const activity = politeActivity.exec(term)
  if (activity) return [{ term, pattern: activity[1] }]
  const thanks = politeThanks.exec(term)
  if (thanks) return [{ term, pattern: thanks[1] }]

  let segmenter = chinese
  if (kana.test(term)) segmenter = japanese
  const words: Component[] = []
  let fragment = ''
  for (const { segment } of segmenter.segment(term)) {
    if (segment.length === 1) {
      fragment += segment
      continue
    }
    if (words.length && connector.test(fragment)) fragment = ''
    if (!fragment && color.test(segment)) {
      fragment = segment
      continue
    }
    // Expand only a standalone color and keep it adjacent to the object it describes.
    if (color.test(fragment) && hanNoun.test(segment)) {
      words.push({ term: fragment + segment, pattern: fragment[0] + '\u8272?\u7684?' + segment })
      fragment = ''
      continue
    }
    if (fragment) words.push({ term: fragment })
    words.push({ term: segment })
    fragment = ''
  }
  if (fragment) words.push({ term: fragment })
  if (words.some((word) => word.term.length === 1 && !speciesAliases.has(word.term)))
    return [{ term }]
  return words
}

// Match simple plurals and doubled consonants in both directions (pat/pats, nap/napping).
function englishAlternative(term: string) {
  if (term === 'cheers') return
  const plural = /^([a-z]{2,}[bdgklmnprt])s$/.exec(term)
  if (plural) return plural[1]
  const doubled = /^([a-z]+[aeiou]([bdgmnprt]))\2ing$/.exec(term)
  if (doubled) return doubled[1]
  if (/^[b-df-hj-np-tv-z]+[aeiou][bdgmnprt]$/.test(term)) return term + term.at(-1) + 'ing'
}

// Only allow regular expression syntax that we generate. Match common endings
// like "crying" and "sleepy" without treating "heartbroken" as "heart".
function keywordPattern(term: string, alternative?: string) {
  if (!/^[a-z0-9 ]+$/.test(term)) return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const start = '(^|[^a-z0-9])'
  const end = '($|[^a-z0-9])'
  if (term === 'ok') return start + 'ok(ay)?' + end
  if (term.length < 3) return start + term + end
  const word = term + '(s|es|ed|ing|y|ly|ness)?'
  if (alternative) return start + '(' + word + '|' + alternative + ')' + end
  return start + word + end
}

// Long requests can describe who acts on whom. Keep counts and those relationships literal.
const quantity = /^(?:\d+|both|two|three|four|five|six|seven|eight|nine|ten|many|several)$/u

export function keywordQuery(query: string, catalog: SearchCharacter[]) {
  const words = query.split(' ').filter(Boolean).flatMap(components)
  const terms = new Map(words.map(({ term, pattern }) => [term, pattern]))
  const expandEnglish = words.length <= 2 && !words.some(({ term }) => quantity.test(term))
  const preferred: string[] = []
  const patterns: string[] = []
  const subjects: { pattern: string; ids: string[] }[] = []
  for (const [term, alternative] of terms) {
    const species = speciesAliases.get(term) ?? term
    const ids = catalog.filter((c) => c.species.toLowerCase() === species).map((c) => c.id)
    const original = keywordPattern(term)
    let pattern = alternative ?? original
    if (expandEnglish && !ids.length) {
      const form = englishAlternative(term)
      if (form) pattern = keywordPattern(term, form)
    }
    if (pattern !== original) preferred.push(original)
    if (ids.length) subjects.push({ pattern, ids })
    else patterns.push(pattern)
  }
  const allPatterns = [...patterns, ...subjects.map((subject) => subject.pattern)]
  return { allPatterns, patterns, subjects, preferred, phrase: keywordPattern(query) }
}
