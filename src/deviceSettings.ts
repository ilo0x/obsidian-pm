import { DEFAULT_SETTINGS, type PMSettings } from '@dotpm/core'

/**
 * Settings that belong to one device, not to the vault: a secret calendar address and
 * which projects and tasks this reader folded. They live in Obsidian's local storage,
 * which is per vault and per device, so a data.json shared through git or sync never
 * carries them and two machines don't overwrite each other's.
 */
export const DEVICE_SETTINGS = [
  'calendarIcsUrl',
  'collapsedTasks',
  'collapsedProjects'
] as const satisfies readonly (keyof PMSettings)[]

type DeviceKey = (typeof DEVICE_SETTINGS)[number]

interface LocalStorageHost {
  loadLocalStorage(key: string): unknown
  saveLocalStorage(key: string, data: unknown): void
}

const storageKey = (key: DeviceKey): string => `dotxpm-device:${key}`

/** A stored value counts only if it has the default's shape; anything else is ignored. */
function sameShape(value: unknown, key: DeviceKey): boolean {
  const fallback = DEFAULT_SETTINGS[key]
  if (value === null || value === undefined) return false
  if (Array.isArray(fallback)) return Array.isArray(value)
  return typeof value === typeof fallback && !Array.isArray(value)
}

/**
 * Puts this device's values over the loaded settings. A value data.json still holds is
 * kept when the device has none yet, so it moves over on the next save. Returns true when
 * data.json holds any device setting, so the caller saves and data.json drops them.
 */
export function readDeviceSettings(
  app: LocalStorageHost,
  settings: PMSettings,
  saved: Partial<PMSettings> | null
): boolean {
  const target = settings as unknown as Record<DeviceKey, unknown>
  for (const key of DEVICE_SETTINGS) {
    const local = app.loadLocalStorage(storageKey(key))
    if (sameShape(local, key)) target[key] = local
  }
  return DEVICE_SETTINGS.some((key) => saved !== null && key in saved)
}

/** Stores this device's values and returns the rest, which is what data.json gets. */
export function writeDeviceSettings(app: LocalStorageHost, settings: PMSettings): Partial<PMSettings> {
  const shared: Partial<PMSettings> = { ...settings }
  for (const key of DEVICE_SETTINGS) {
    app.saveLocalStorage(storageKey(key), settings[key])
    Reflect.deleteProperty(shared, key)
  }
  return shared
}
