import { useI18n } from '../../hooks/app/use-i18n'
import { keywordNames, keywordOrder, type Keywords } from '../../utils/sticker/keywords'
import { KeywordInput } from './keyword-input'

// Corrected keywords, one box per language with the interface language first. The four lists
// are sent together, so a language left alone keeps its terms.
export function KeywordCorrection({
  value,
  onChange,
  label,
  hintId,
}: {
  value: Keywords
  onChange: (value: Keywords) => void
  label: string
  hintId: string
}) {
  const { messages, locale, t } = useI18n()
  return (
    <div className="grid gap-x-3 gap-y-2.5 sm:grid-cols-2">
      {keywordOrder(locale).map((language, index) => (
        <KeywordInput
          key={language}
          language={language}
          terms={value[language]}
          onChange={(terms) => onChange({ ...value, [language]: terms })}
          label={t(messages.review.keywordInput, {
            field: label,
            language: keywordNames[language],
          })}
          hintId={hintId}
          autoFocus={index === 0}
        />
      ))}
    </div>
  )
}
