import { expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import { telegramProblem } from './telegram-problem'

const failure = (status: number) => new ApiError(status, 'Failed')

it('explains preview failures by status', () => {
  expect(telegramProblem('preview', failure(400))).toBe('invalidLink')
  expect(telegramProblem('preview', failure(404))).toBe('notFound')
  expect(telegramProblem('preview', failure(409))).toBe('unsupported')
  expect(telegramProblem('preview', failure(502))).toBe('unavailable')
  expect(telegramProblem('preview', failure(503))).toBe('notConfigured')
})

it('reads a missing record while confirming as an expired preview', () => {
  expect(telegramProblem('confirm', failure(404))).toBe('expired')
  expect(telegramProblem('confirm', failure(502))).toBe('download')
  expect(telegramProblem('confirm', failure(503))).toBe('notConfigured')
})

it('leaves other failures to the shared API messages', () => {
  expect(telegramProblem('preview', failure(0))).toBeUndefined()
  expect(telegramProblem('confirm', failure(400))).toBeUndefined()
  expect(telegramProblem('confirm', failure(500))).toBeUndefined()
  expect(telegramProblem('preview', new Error('Offline'))).toBeUndefined()
})
