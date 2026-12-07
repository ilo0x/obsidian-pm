import { DEFAULT_SETTINGS, type PMSettings } from '@dotpm/core'
import { describe, expect, it } from 'vitest'
import { readDeviceSettings, writeDeviceSettings } from './deviceSettings'

function fakeApp(initial: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    loadLocalStorage: (key: string) => store.get(key) ?? null,
    saveLocalStorage: (key: string, data: unknown) => {
      store.set(key, data)
    }
  }
}

const fresh = (): PMSettings => structuredClone(DEFAULT_SETTINGS)

describe('device settings', () => {
  it('keeps device values out of what data.json gets', () => {
    const app = fakeApp()
    const settings = fresh()
    settings.calendarIcsUrl = 'https://example.test/basic.ics'
    settings.collapsedProjects = ['A.md']
    settings.collapsedTasks = { 'A.md': ['t1'] }
    const shared = writeDeviceSettings(app, settings)
    expect('calendarIcsUrl' in shared).toBe(false)
    expect('collapsedProjects' in shared).toBe(false)
    expect('collapsedTasks' in shared).toBe(false)
    expect(shared.projectsFolder).toBe(settings.projectsFolder)
    expect(app.store.get('dotxpm-device:calendarIcsUrl')).toBe('https://example.test/basic.ics')
    expect(settings.collapsedProjects).toEqual(['A.md'])
  })

  it('takes over values data.json still holds and asks for a save', () => {
    const app = fakeApp()
    const saved = { calendarIcsUrl: 'https://example.test/basic.ics', collapsedProjects: ['A.md'] }
    const settings = Object.assign(fresh(), saved)
    expect(readDeviceSettings(app, settings, saved)).toBe(true)
    expect(settings.calendarIcsUrl).toBe('https://example.test/basic.ics')
    expect(settings.collapsedProjects).toEqual(['A.md'])
  })

  it("prefers this device's values over a shared data.json", () => {
    const app = fakeApp({ 'dotxpm-device:collapsedProjects': ['Mine.md'] })
    const saved = { collapsedProjects: ['Theirs.md'] }
    const settings = Object.assign(fresh(), saved)
    readDeviceSettings(app, settings, saved)
    expect(settings.collapsedProjects).toEqual(['Mine.md'])
  })

  it('needs no save when data.json holds no device settings', () => {
    const app = fakeApp({ 'dotxpm-device:calendarIcsUrl': 'https://example.test/basic.ics' })
    const settings = fresh()
    expect(readDeviceSettings(app, settings, { projectsFolder: 'Projects' })).toBe(false)
    expect(settings.calendarIcsUrl).toBe('https://example.test/basic.ics')
    expect(readDeviceSettings(app, fresh(), null)).toBe(false)
  })

  it('ignores a stored value of the wrong shape', () => {
    const app = fakeApp({ 'dotxpm-device:collapsedTasks': ['not', 'a', 'map'], 'dotxpm-device:calendarIcsUrl': 42 })
    const settings = fresh()
    readDeviceSettings(app, settings, null)
    expect(settings.collapsedTasks).toEqual({})
    expect(settings.calendarIcsUrl).toBe('')
  })
})
