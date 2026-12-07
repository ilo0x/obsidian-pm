import { describe, expect, it } from 'vitest'
import { asDate, asList, followUpDate, isCold, nameMatcher, normalizePhase, phaseIndex } from './values'

describe('values', () => {
  it('reads lists and dates', () => {
    expect(asList('[[Ilo]]')).toEqual(['[[Ilo]]'])
    expect(asList(['a', '', null, 'b'])).toEqual(['a', 'b'])
    expect(asList(null)).toEqual([])
    expect(asDate('2026-12-05T10:00')).toBe('2026-12-05')
    expect(asDate('soon')).toBe('')
  })

  it('reads a phase however the vault wrote it', () => {
    expect(normalizePhase('0 - Voorbereiding')).toBe('0. Voorbereiding')
    expect(normalizePhase('3')).toBe('3. Verdieping')
    expect(normalizePhase('geen interesse')).toBe('Verloren')
    expect(normalizePhase('on hold')).toBe('On hold')
    expect(normalizePhase('Iets anders')).toBe('Iets anders')
    expect(normalizePhase('')).toBeNull()
    expect(phaseIndex('4. Pilot')).toBe(4)
    expect(phaseIndex('On hold')).toBe(-1)
  })

  it('calls a contact cold after three weeks', () => {
    expect(isCold('2026-11-01', '2026-12-05')).toBe(true)
    expect(isCold('2026-11-20', '2026-12-05')).toBe(false)
    expect(isCold('', '2026-12-05')).toBe(false)
  })

  it('finds a name in a title only as whole words', () => {
    expect(nameMatcher('Meeting - De Poel - Coördinatie 01')('de poel')).toBe(true)
    expect(nameMatcher('Koffie met Erik Schrooten')('erik schrooten')).toBe(true)
    expect(nameMatcher('Overleg Eeklose academie')('eeklo')).toBe(false)
    expect(nameMatcher('Lunch Janssens')('jan')).toBe(false)
    expect(nameMatcher('Anything')('')).toBe(false)
  })

  it('runs a follow-up timer from the last contact, else the first', () => {
    expect(followUpDate({}, '2026-11-22')).toBeNull()
    expect(followUpDate({ opvolgen_na: '' }, '2026-11-22')).toBeNull()
    expect(followUpDate({ opvolgen_na: 14 }, '2026-11-22')).toBe('2026-12-06')
    expect(followUpDate({ opvolgen_na: '30' }, '2026-11-01')).toBe('2026-12-01')
    expect(followUpDate({ opvolgen_na: 60, eerste_contact: '2026-11-01' }, '')).toBe('2026-12-31')
    expect(followUpDate({ opvolgen_na: 60 }, '')).toBe('')
  })
})
