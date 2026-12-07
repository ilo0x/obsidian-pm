import { normalizePath, type App, type Plugin, type TFile } from 'obsidian'
import {
  type PMSettings,
  asDate,
  asList,
  asText,
  CLIENT_FLAG,
  CONTACT_FLAG,
  displayName,
  followUpDate,
  type Frontmatter,
  latestDate,
  nameKey,
  newestLogDate,
  normalizePhase,
  ORG_FLAG,
  today,
  CALENDAR_ID_KEY
} from '@dotpm/core'
import type { VaultIndex } from '#store'
import { refToPath } from '#store/refs'

/** A follow-up timer's state, on contacts, clients and orgs. */
export interface FollowUpState {
  /** When the follow-up timer runs out ('' at once), or null with no timer. */
  followUp: string | null
  /** Whether that day has passed: time to follow up. */
  followUpDue: boolean
}

const NO_FOLLOW_UP: FollowUpState = { followUp: null, followUpDue: false }

export interface ClientEntry extends FollowUpState {
  path: string
  name: string
  fm: Frontmatter
  /** Whether the note is also a dotpm project, so it has tasks of its own. */
  isProject: boolean
  phase: string | null
  /** The newest touch with the school or anyone there. */
  lastContact: string
}

/** An organisation we know people at but do not sell to: a sub-project of the follow-up project. */
export interface OrgEntry extends FollowUpState {
  path: string
  name: string
  fm: Frontmatter
  /** The newest touch with the org or anyone there. */
  lastContact: string
}

/** One organisation a contact names: a client, an org, or text that is neither. */
export interface Place {
  /** As written in `organisatie`. */
  raw: string
  /** The client's or org's note, or null for text. */
  path: string | null
  name: string
  client: boolean
}

export interface ContactEntry extends FollowUpState {
  path: string
  name: string
  fm: Frontmatter
  /** Every organisation `organisatie` names, in order. They are at each client and org of them. */
  places: Place[]
  /** The first client they are at, by link or by name: their home, where their tasks go. */
  clientPath: string | null
  /** The first org they are at: their home when they are at no client. */
  orgPath: string | null
  /** The organisations as shown: clients' and orgs' names, or the text written, joined. */
  organisation: string
  /** The newest of: the logged last contact, a meeting they attended, a daily note naming them, a task about them done. */
  lastContact: string
  /** The soonest open task or coming meeting with them. */
  next: LinkedTask | null
}

/** A task tied to clients or contacts: by its links, or by living in a client's project. */
export interface LinkedTask {
  path: string
  title: string
  projectPath: string | null
  status: string
  done: boolean
  /** When it happens. A meeting happens on its due date; its start is when preparing began. */
  date: string
  /** The due date as written, which is the date a meeting is on. */
  due: string
  /** When a meeting starts, `HH:MM`, if it says. */
  time: string
  /** A meeting pulled from the calendar, whose date and time the calendar decides. */
  pulled: boolean
  completed: string
  /** A task of type Meeting. */
  meeting: boolean
  /** Still to do: open, and not a meeting whose day has passed. */
  upcoming: boolean
  /** A meeting whose day has come. */
  happened: boolean
  /**
   * When it was contact, or '': a meeting on its own day once that has come, never on the
   * day it was ticked done, which can be weeks later; another task on the day it was done.
   */
  touched: string
  assignees: string[]
  clientPaths: string[]
  contactPaths: string[]
}

export interface Mention {
  date: string
  /** The daily note naming the person or client. */
  path: string
}

/** The clients and orgs a contact is at, each once. */
export function placePaths(contact: ContactEntry): string[] {
  return [...new Set(contact.places.flatMap((p) => (p.path ? [p.path] : [])))]
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/**
 * Every client, org and contact in the vault, found by their flag wherever they live, with the
 * tasks, meetings and daily notes that touch them. Built from the metadata cache and the
 * task index on first use and again after a change that concerns it, and only reports a
 * change when something the People pages show changed, so typing in a note's body does not
 * redraw them. With no page listening it does nothing until it is asked.
 */
export class PeopleIndex {
  private clientList: ClientEntry[] = []
  private contactList: ContactEntry[] = []
  private orgList: OrgEntry[] = []
  private clientByPath = new Map<string, ClientEntry>()
  private orgByPath = new Map<string, OrgEntry>()
  private contactByPath = new Map<string, ContactEntry>()
  /** People and tasks by the client or org they belong to. The two kinds never share a path. */
  private contactsAt = new Map<string, ContactEntry[]>()
  private tasksAt = new Map<string, LinkedTask[]>()
  private tasksByContact = new Map<string, LinkedTask[]>()
  private mentionsByPath = new Map<string, Mention[]>()
  private taskList: LinkedTask[] = []
  private dirty = true
  private signature = ''
  private handlers = new Set<() => void>()
  private timer: number | null = null
  /** The newest logged touch in each client, org and contact note, read from its body. */
  private logDates = new Map<string, string>()
  /** Notes whose body has been asked for, so each is read once. */
  private logReads = new Set<string>()

  constructor(
    private app: App,
    private tasks: VaultIndex,
    private settings: () => PMSettings
  ) {}

  register(plugin: Plugin): void {
    const changed = (): void => this.markDirty()
    // `resolve` comes once a changed note's links are known, which daily-note mentions need.
    plugin.registerEvent(
      this.app.metadataCache.on('resolve', (file) => {
        if (this.concerns(file)) this.markDirty()
      })
    )
    plugin.registerEvent(this.app.metadataCache.on('changed', (file, data) => this.logChanged(file, data)))
    plugin.registerEvent(this.app.metadataCache.on('resolved', changed))
    plugin.registerEvent(this.app.metadataCache.on('deleted', changed))
    plugin.registerEvent(
      this.app.vault.on('rename', (_file, oldPath) => {
        this.logDates.delete(oldPath)
        this.logReads.delete(oldPath)
        changed()
      })
    )
    plugin.register(this.tasks.onChange(changed))
    plugin.register(() => {
      if (this.timer !== null) window.clearTimeout(this.timer)
    })
  }

  onChange(handler: () => void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  clients(): ClientEntry[] {
    this.ensure()
    return this.clientList
  }

  contacts(): ContactEntry[] {
    this.ensure()
    return this.contactList
  }

  orgs(): OrgEntry[] {
    this.ensure()
    return this.orgList
  }

  org(path: string): OrgEntry | null {
    this.ensure()
    return this.orgByPath.get(path) ?? null
  }

  client(path: string): ClientEntry | null {
    this.ensure()
    return this.clientByPath.get(path) ?? null
  }

  contact(path: string): ContactEntry | null {
    this.ensure()
    return this.contactByPath.get(path) ?? null
  }

  /** Everyone at a client or org. */
  contactsOf(path: string): ContactEntry[] {
    this.ensure()
    return this.contactsAt.get(path) ?? []
  }

  /** Tasks and meetings tied to a client or org, its people, or living in its project, soonest first. */
  tasksOf(path: string): LinkedTask[] {
    this.ensure()
    return this.tasksAt.get(path) ?? []
  }

  tasksOfContact(contactPath: string): LinkedTask[] {
    this.ensure()
    return this.tasksByContact.get(contactPath) ?? []
  }

  /** Daily notes naming a client or contact, newest first. */
  mentionsOf(path: string): Mention[] {
    this.ensure()
    return this.mentionsByPath.get(path) ?? []
  }

  /** Reads the vault again now, and tells the pages when anything they show changed. */
  refresh(): void {
    this.build()
    this.notify()
  }

  /** Tells the pages, when anything they show changed since they were last told. */
  private notify(): void {
    if (!this.handlers.size) return
    const signature = JSON.stringify([
      this.clientList,
      this.orgList,
      this.contactList,
      this.taskList,
      [...this.mentionsByPath]
    ])
    if (signature === this.signature) return
    this.signature = signature
    for (const handler of this.handlers) handler()
  }

  private ensure(): void {
    if (this.dirty) this.build()
  }

  private markDirty(): void {
    this.dirty = true
    if (this.handlers.size) this.schedule()
  }

  /** A note that is, or was, a client, org or contact, or a daily note that could name one. */
  private concerns(file: TFile): boolean {
    const { path } = file
    if (this.clientByPath.has(path) || this.orgByPath.has(path) || this.contactByPath.has(path)) return true
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter
    if (fm?.[CLIENT_FLAG] === true || fm?.[ORG_FLAG] === true || fm?.[CONTACT_FLAG] === true) return true
    return file.path.startsWith(`${this.dailyFolder()}/`)
  }

  private dailyFolder(): string {
    return normalizePath(this.settings().dailyNotesFolder.trim() || 'Daily Notes')
  }

  private schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.timer = null
      // A page drawn since the change has rebuilt already.
      this.ensure()
      this.notify()
    }, 150)
  }

  /**
   * A client, org or contact note changed: its newest log date is read again. When that moved
   * and `laatste_contact` still held the old one, the property follows the log, so a log
   * line taken out takes the last contact back with it. A date set by hand is left alone.
   */
  private logChanged(file: TFile, body: string): void {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter
    if (fm?.[CLIENT_FLAG] !== true && fm?.[ORG_FLAG] !== true && fm?.[CONTACT_FLAG] !== true) return
    const newest = newestLogDate(body)
    const before = this.logDates.get(file.path)
    this.logDates.set(file.path, newest)
    this.logReads.add(file.path)
    if (before === undefined || before === newest || asDate(fm.laatste_contact) !== before) return
    void this.app.fileManager.processFrontMatter(file, (front: Record<string, unknown>) => {
      if (asDate(front.laatste_contact) === before) front.laatste_contact = newest || null
    })
  }

  /** Reads the logs of notes not read yet, and rebuilds once they are in. */
  private readLogs(paths: string[]): void {
    for (const path of paths) {
      if (this.logReads.has(path)) continue
      this.logReads.add(path)
      const file = this.app.vault.getFileByPath(path)
      if (file) void this.readLog(file)
    }
  }

  private async readLog(file: TFile): Promise<void> {
    const body = await this.app.vault.cachedRead(file)
    // A change seen meanwhile is newer than what was read.
    if (this.logDates.has(file.path)) return
    const newest = newestLogDate(body)
    this.logDates.set(file.path, newest)
    if (newest) this.markDirty()
  }

  private build(): void {
    this.dirty = false
    const { metadataCache, vault } = this.app
    const clients: ClientEntry[] = []
    const orgs: OrgEntry[] = []
    const contactNotes: { path: string; name: string; fm: Frontmatter }[] = []
    for (const file of vault.getMarkdownFiles()) {
      const fm = metadataCache.getFileCache(file)?.frontmatter
      if (!fm) continue
      const name = (): string => asText(fm.title) || file.basename
      // A note flagged both ways is a client.
      if (fm[CLIENT_FLAG] === true) {
        const phase = normalizePhase(fm.fase)
        clients.push({
          path: file.path,
          name: name(),
          fm,
          isProject: fm['pm-project'] === true,
          phase,
          lastContact: '',
          ...NO_FOLLOW_UP
        })
      } else if (fm[ORG_FLAG] === true) {
        orgs.push({ path: file.path, name: name(), fm, lastContact: '', ...NO_FOLLOW_UP })
      }
      if (fm[CONTACT_FLAG] === true) contactNotes.push({ path: file.path, name: file.basename, fm })
    }
    clients.sort((a, b) => a.name.localeCompare(b.name))
    orgs.sort((a, b) => a.name.localeCompare(b.name))
    const clientByPath = new Map(clients.map((c) => [c.path, c]))
    const orgByPath = new Map(orgs.map((o) => [o.path, o]))
    // Clients go in last, so a client wins a name an org shares.
    const pathByName = new Map<string, string>()
    for (const entry of [...orgs, ...clients]) {
      pathByName.set(nameKey(entry.name), entry.path)
      pathByName.set(nameKey(entry.path.slice(entry.path.lastIndexOf('/') + 1, -3)), entry.path)
    }
    const contactPaths = new Set(contactNotes.map((c) => c.path))

    /** A link, or a client's or org's name: the path of the client, org or contact it means. */
    const resolve = (raw: string, from: string): string | null => {
      const path = refToPath(this.app, raw, from)
      if (path) return clientByPath.has(path) || orgByPath.has(path) || contactPaths.has(path) ? path : null
      return raw.startsWith('[[') ? null : (pathByName.get(nameKey(raw)) ?? null)
    }

    const contacts: ContactEntry[] = contactNotes.map(({ path, name, fm }) => {
      const places = asList(fm.organisatie).map((raw): Place => {
        const at = resolve(raw, path)
        const entry = at ? (clientByPath.get(at) ?? orgByPath.get(at)) : undefined
        return {
          raw,
          path: entry?.path ?? null,
          name: entry?.name ?? displayName(raw),
          client: !!at && clientByPath.has(at)
        }
      })
      return {
        path,
        name,
        fm,
        places,
        clientPath: places.find((p) => p.client)?.path ?? null,
        orgPath: places.find((p) => p.path && !p.client)?.path ?? null,
        organisation: places.map((p) => p.name).join(', '),
        lastContact: asDate(fm.laatste_contact),
        next: null,
        ...NO_FOLLOW_UP
      }
    })
    contacts.sort((a, b) => a.name.localeCompare(b.name))
    const contactsAt = new Map<string, ContactEntry[]>()
    for (const contact of contacts) {
      for (const at of placePaths(contact)) push(contactsAt, at, contact)
    }

    // Tasks: tied by their links, or by living in a client's or org's project.
    const now = today().toString()
    // The last contact counts only what already happened.
    const past = (date: string): string => (date && date <= now ? date : '')
    const linked: LinkedTask[] = []
    const completeByProject = new Map<string, Set<string>>()
    for (const ref of this.tasks.allTaskRefs()) {
      if (ref.archived) continue
      const file = vault.getFileByPath(ref.path)
      const fm = (file ? metadataCache.getFileCache(file)?.frontmatter : undefined) ?? {}
      const resolved = (key: string): string[] =>
        asList(fm[key])
          .map((raw) => resolve(raw, ref.path))
          .filter((p): p is string => !!p)
      const attendees = resolved('aanwezigen')
      const clientLinks = [...new Set([...resolved('klant'), ...attendees.filter((p) => clientByPath.has(p))])]
      const people = [...new Set([...resolved('contacten'), ...attendees])].filter((p) => contactPaths.has(p))
      const home = ref.projectPath && (clientByPath.has(ref.projectPath) || orgByPath.has(ref.projectPath))
      if (!clientLinks.length && !people.length && !home) continue
      let complete = ref.projectPath ? completeByProject.get(ref.projectPath) : undefined
      if (ref.projectPath && !complete) {
        const project = this.tasks.projectRef(ref.projectPath)
        complete = project ? this.tasks.completeStatuses(project) : new Set()
        completeByProject.set(ref.projectPath, complete)
      }
      const meeting = ref.type === 'meeting'
      const date = meeting ? ref.due : ref.due || ref.start
      const done = !!complete?.has(ref.status) || !!ref.completed
      const happened = meeting && !!date && date <= now
      linked.push({
        path: ref.path,
        title: ref.title,
        projectPath: ref.projectPath,
        status: ref.status,
        done,
        date,
        due: ref.due,
        time: meeting ? asText(fm.tijd) : '',
        pulled: !!fm[CALENDAR_ID_KEY],
        completed: ref.completed,
        meeting,
        upcoming: !done && !(meeting && date && date < now),
        happened,
        touched: meeting ? (happened ? date : '') : done ? past(ref.completed) : '',
        assignees: ref.assignees,
        clientPaths: clientLinks,
        contactPaths: people
      })
    }
    linked.sort((a, b) => (a.date || '9').localeCompare(b.date || '9'))

    const contactByPath = new Map(contacts.map((c) => [c.path, c]))
    const tasksByContact = new Map<string, LinkedTask[]>()
    const tasksAt = new Map<string, LinkedTask[]>()
    for (const task of linked) {
      for (const path of task.contactPaths) push(tasksByContact, path, task)
      const owners = new Set(task.clientPaths)
      const home = task.projectPath
      if (home && (clientByPath.has(home) || orgByPath.has(home))) owners.add(home)
      for (const path of task.contactPaths) {
        const contact = contactByPath.get(path)
        for (const at of contact ? placePaths(contact) : []) owners.add(at)
      }
      for (const path of owners) push(tasksAt, path, task)
    }

    // Daily notes naming a client, org or contact.
    const mentions = new Map<string, Mention[]>()
    const daily = `${this.dailyFolder()}/`
    for (const [source, targets] of Object.entries(metadataCache.resolvedLinks)) {
      if (!source.startsWith(daily)) continue
      const date = /(\d{4}-\d{2}-\d{2})\.md$/.exec(source)?.[1]
      if (!date) continue
      for (const target of Object.keys(targets)) {
        const named = clientByPath.has(target) || orgByPath.has(target) || contactPaths.has(target)
        if (named) push(mentions, target, { date, path: source })
      }
    }
    for (const list of mentions.values()) list.sort((a, b) => b.date.localeCompare(a.date))

    // What a note itself says: `laatste_contact`, and the newest line of its contact log.
    this.readLogs([...contacts, ...clients, ...orgs].map((entry) => entry.path))
    const logged = (entry: { path: string; fm: Frontmatter }): string =>
      latestDate([asDate(entry.fm.laatste_contact), past(this.logDates.get(entry.path) ?? '')])
    const mentionDates = (path: string): string[] => (mentions.get(path) ?? []).map((m) => past(m.date))
    for (const contact of contacts) {
      const touches = tasksByContact.get(contact.path) ?? []
      contact.lastContact = latestDate([
        logged(contact),
        ...touches.map((task) => task.touched),
        ...mentionDates(contact.path)
      ])
      // Sorted by date already, undated last.
      contact.next = touches.find((task) => task.upcoming) ?? null
    }
    for (const client of clients) {
      client.lastContact = latestDate([
        logged(client),
        ...(contactsAt.get(client.path) ?? []).map((c) => c.lastContact),
        ...(tasksAt.get(client.path) ?? []).filter((task) => task.happened).map((task) => task.date),
        ...mentionDates(client.path)
      ])
    }

    // An org's last contact is only real contact: the last touch logged with the org or anyone
    // there, or the last meeting that happened, in its project or with its people. Daily notes
    // naming it and tasks ticked off are work about it, not contact.
    for (const org of orgs) {
      org.lastContact = latestDate([
        logged(org),
        ...(contactsAt.get(org.path) ?? []).map(logged),
        ...(tasksAt.get(org.path) ?? []).filter((task) => task.happened).map((task) => task.date)
      ])
    }

    for (const entry of [...contacts, ...clients, ...orgs]) {
      entry.followUp = followUpDate(entry.fm, entry.lastContact)
      entry.followUpDue = entry.followUp !== null && entry.followUp < now
    }

    this.clientList = clients
    this.clientByPath = clientByPath
    this.orgList = orgs
    this.orgByPath = orgByPath
    this.contactList = contacts
    this.contactByPath = contactByPath
    this.contactsAt = contactsAt
    this.tasksAt = tasksAt
    this.tasksByContact = tasksByContact
    this.mentionsByPath = mentions
    this.taskList = linked
  }
}
