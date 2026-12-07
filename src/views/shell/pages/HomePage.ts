import { setIcon } from 'obsidian'
import type PMPlugin from '#main'
import { asList, displayName, formatDateLong, formatDateShort, projectProgress, t, today } from '@dotpm/core'
import { Avatar, bindOpen, Chip, safeAsync } from '@dotpm/ui'
import type { ClientEntry, ContactEntry, OrgEntry } from '../../../people/PeopleIndex'
import { followUpBase } from '../../../people/peopleOps'
import { personColor, type ProjectRef } from '#store'
import { projectListItems } from '../../ProjectListRenderer'
import { sinceLabel } from './people/common'
import { card, dueTasks, pageHeader, projectCard, type PageActions } from './shared'

function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return t('shell.goodMorning')
  return hour < 18 ? t('shell.goodAfternoon') : t('shell.goodEvening')
}

/** A line under Needs attention: a task, a meeting, or someone whose follow-up timer ran out. */
interface AttentionItem {
  kind: keyof typeof KINDS
  /** The note it is about, which person colours are read from. */
  path: string
  /** When it is due. '' for a follow-up with no date to count from: due already. */
  date: string
  title: string
  /** The top-level project it falls under, such as Sales, Marketing or Netwerk. */
  area: ProjectRef | null
  meta: string
  /** Who is responsible: a task's assignees, a contact's, client's or org's owners. */
  owners: string[]
  open: (inTab: boolean) => void
}

type Open = (path: string, inTab?: boolean) => void

const KINDS = {
  task: { icon: 'square-x', label: 'common.task' },
  meeting: { icon: 'calendar-days', label: 'taskForm.typeMeeting' },
  followUp: { icon: 'alarm-clock', label: 'people.followUpDue' }
} as const

export function renderHomePage(parent: HTMLElement, plugin: PMPlugin, actions: PageActions): void {
  const { actions: bar } = pageHeader(parent, t('shell.title'), greeting(), formatDateLong(today().toString()))
  const newProject = bar.createEl('button', { cls: 'pmc-btn', text: `+ ${t('common.project')}` })
  newProject.addEventListener('click', actions.newProject)

  const body = parent.createDiv('pmc-page-body pmc-home')
  const left = body.createDiv('pmc-col')
  const right = body.createDiv('pmc-col')
  const now = today().toString()
  const areaOf = (path: string | null): ProjectRef | null =>
    path ? (plugin.index.ancestorRefs(path)[0] ?? plugin.index.projectRef(path)) : null

  // Attention: overdue, the coming week, and contacts, clients and orgs due a follow-up, by date.
  const tasks: AttentionItem[] = dueTasks(plugin, 7).map((task) => ({
    kind: task.type === 'meeting' ? 'meeting' : 'task',
    path: task.path,
    date: task.due,
    title: task.title,
    area: areaOf(task.projectPath),
    meta: (task.projectPath && plugin.index.projectRef(task.projectPath)?.title) || '',
    owners: task.assignees,
    open: (inTab) => actions.openTask(task.path, inTab)
  }))
  const { people } = plugin
  const base = followUpBase(plugin)
  // Each with the project it falls under: someone at no client or org is followed up under the follow-up project.
  const followable: { entry: ContactEntry | ClientEntry | OrgEntry; project: string | null; open: Open }[] = [
    ...people.contacts().map((entry) => ({
      entry,
      project: entry.clientPath ?? entry.orgPath ?? base,
      open: actions.openContact
    })),
    ...people.clients().map((entry) => ({ entry, project: entry.path, open: actions.openClient })),
    ...people.orgs().map((entry) => ({ entry, project: entry.path, open: actions.openOrg }))
  ]
  const followUps: AttentionItem[] = followable
    .filter(({ entry }) => entry.followUpDue)
    .map(({ entry, project, open }) => ({
      kind: 'followUp',
      path: entry.path,
      date: entry.followUp ?? '',
      title: entry.name,
      area: areaOf(project),
      meta: entry.lastContact
        ? t('people.followUpSince', { since: sinceLabel(entry.lastContact) })
        : t('people.followUpDue'),
      owners: asList(entry.fm.opvolging),
      open: (inTab) => open(entry.path, inTab)
    }))
  const items = [...followUps, ...tasks].sort((a, b) => a.date.localeCompare(b.date))
  const overdue = tasks.filter((item) => item.date < now).length
  const counts = [
    `${items.length}`,
    overdue ? `${overdue} ${t('shell.overdue')}` : '',
    followUps.length ? `${followUps.length} ${t('shell.followUps')}` : ''
  ].filter(Boolean)
  const attention = card(
    left,
    `${t('shell.attention')} — ${counts.join(' · ')}`,
    undefined,
    overdue > 0 ? 'red' : followUps.length > 0 ? 'amber' : undefined
  )
  if (items.length === 0) attention.createDiv({ cls: 'pmc-empty', text: t('shell.allClear') })
  for (const item of items.slice(0, 20)) attentionRow(attention, plugin, item, now)

  // Active projects: unfinished first, then by how late they are.
  const projectItems = projectListItems(plugin)
    .filter((item) => projectProgress(item) !== 'complete')
    .sort((a, b) => b.overdue - a.overdue || (a.latestDue || '9').localeCompare(b.latestDue || '9'))
  const projects = card(right, `${t('shell.activeProjects')} — ${projectItems.length}`, {
    text: t('shell.openProjects'),
    onClick: safeAsync(() => actions.open({ kind: 'vault' }))
  })
  if (projectItems.length === 0) projects.createDiv({ cls: 'pmc-empty', text: t('shell.noProjects') })
  for (const item of projectItems.slice(0, 6)) {
    projectCard(projects, item, (inTab) => actions.open({ kind: 'subtree', path: item.path }, inTab))
  }
}

/** Date, what kind of thing it is, what it is and where it falls, and who is responsible. */
function attentionRow(parent: HTMLElement, plugin: PMPlugin, item: AttentionItem, now: string): void {
  const row = parent.createDiv('pmc-row')
  row.createSpan({
    cls: 'pmc-row-time' + (item.date < now ? ' is-late' : ''),
    text: item.date ? formatDateShort(item.date) : t('people.today')
  })
  const kind = KINDS[item.kind]
  setIcon(row.createSpan({ cls: `pmc-row-kind is-${item.kind}`, attr: { 'aria-label': t(kind.label) } }), kind.icon)
  const text = row.createDiv('pmc-row-text')
  text.createDiv({ cls: 'pmc-row-title', text: item.title })
  // The project itself is left out of the meta line when it is the top-level one.
  const meta = item.meta === item.area?.title ? '' : item.meta
  if (item.area || meta) {
    const line = text.createDiv('pmc-row-meta')
    if (item.area) {
      const area = new Chip(line).setTag().setDot().setSize('sm').setLabel(item.area.title)
      if (item.area.color) area.setColor(item.area.color)
    }
    if (meta) line.createSpan({ text: meta })
  }
  if (item.owners.length) {
    const owners = row.createDiv('pmc-row-owners')
    for (const owner of item.owners) {
      const name = displayName(owner)
      const chip = owners.createSpan('pmc-row-owner')
      new Avatar(chip)
        .setName(name)
        .setColor(personColor(plugin.app, owner, item.path))
        .setSize('sm')
      chip.createSpan({ text: name })
    }
  }
  bindOpen(row, item.open)
}
