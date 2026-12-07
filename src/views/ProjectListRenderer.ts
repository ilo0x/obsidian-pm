import { Menu } from 'obsidian'
import type PMPlugin from '#main'
import { folderOf, projectFolderOf, type ProjectRef } from '#store'
import {
  type ProjectGroupBy,
  type ProjectListField,
  type ProjectListGroup,
  type ProjectListItem,
  type ProjectListRow,
  formatDateShort,
  dateUrgency,
  placementOrders,
  t
} from '@dotpm/core'
import { safeAsync, CollapseToggle, ProjectRow, projectFieldLabel } from '@dotpm/ui'
import { linkedRefs } from './linkedRefs'
import { openProjectCreate } from '#ui/ModalFactory'

const columns = (fields: ProjectListField[]): { label: string; cls?: string }[] => [
  { label: '' },
  { label: t('columns.project'), cls: 'pm-project-th-title' },
  ...fields.map((field) => ({ label: projectFieldLabel(field) })),
  { label: '' }
]

export interface ProjectListContext {
  plugin: PMPlugin
  contentEl: HTMLElement
  /** The columns after the title, in order. */
  fields: ProjectListField[]
  /** `inTab` is a middle click: open in a new Obsidian tab. */
  openProject: (path: string, inTab?: boolean) => Promise<void>
  openOverview: (path: string, inTab?: boolean) => Promise<void>
  /** Draws the list again after a row changed something about it. */
  redraw: () => void
  /** No sort is picked, so the tree order shows and a project can be dropped above or below another. */
  manualOrder: boolean
}

/** Every project the list covers, as trees, with the rolled-up counts a parent row shows. */
export function projectListItems(plugin: PMPlugin): ProjectListItem[] {
  const { index } = plugin
  const showArchived = plugin.settings.showArchivedProjects
  const itemOf = (ref: ProjectRef): ProjectListItem => {
    const children = index.childRefs(ref.path, showArchived)
    const { total, done } = children.length ? index.rollupCounts(ref) : index.counts(ref)
    const { overdue, latestDue } = children.length ? index.rollupDueSummary(ref) : index.dueSummary(ref)
    return {
      path: ref.path,
      title: ref.title,
      folder: folderOf(projectFolderOf(plugin.app, ref.path) ?? ref.path),
      tags: ref.tags,
      done,
      total,
      overdue,
      latestDue,
      children: children.map(itemOf)
    }
  }
  return index.rootRefs(showArchived).map(itemOf)
}

/** The rows, each group under a heading row that collapses it; `collapsedGroups` is edited in place. */
export function renderProjectTable(
  ctx: ProjectListContext,
  groups: ProjectListGroup[],
  groupBy: ProjectGroupBy,
  collapsedGroups: Set<string>
): void {
  const wrapper = ctx.contentEl.createDiv('pm-table-wrapper')
  wrapper.setAttr('data-borders', ctx.plugin.settings.lineBorders)
  const table = wrapper.createEl('table', { cls: 'pm-table pm-project-table' })
  const headRow = table.createEl('thead').createEl('tr')
  const header = columns(ctx.fields)
  for (const column of header) headRow.createEl('th', { text: column.label, cls: column.cls })
  const tbody = table.createEl('tbody')
  for (const group of groups) {
    const collapsed = group.key !== null && collapsedGroups.has(group.key)
    if (group.key !== null) {
      const key = group.key
      const row = tbody.createEl('tr', { cls: 'pm-project-group-row' })
      const cell = row.createEl('td', { attr: { colspan: String(header.length) } })
      const inner = cell.createDiv('pm-project-group')
      new CollapseToggle(inner, {
        collapsed,
        subject: groupLabel(groupBy, key),
        onToggle: () => {
          if (collapsed) collapsedGroups.delete(key)
          else collapsedGroups.add(key)
          ctx.redraw()
        }
      })
      inner.createSpan({ cls: 'pm-project-group-label', text: groupLabel(groupBy, key) })
      inner.createSpan({ cls: 'pm-project-group-count', text: String(group.count) })
    }
    if (!collapsed) for (const row of group.rows) renderRow(ctx, tbody, row)
  }
}

function groupLabel(groupBy: ProjectGroupBy, key: string): string {
  if (groupBy === 'tag') return key ? `#${key}` : t('list.noTag')
  return key ? `${key}/` : t('list.noFolder')
}

function renderRow(ctx: ProjectListContext, tbody: HTMLElement, row: ProjectListRow): void {
  const { index } = ctx.plugin
  const { item } = row
  const ref = index.projectRef(item.path)
  if (!ref) return
  const projectRow = new ProjectRow(tbody, {
    title: ref.title,
    icon: ref.icon,
    color: ref.color,
    depth: row.depth,
    treeGuides: ctx.plugin.settings.showSubtreeConnections ? row.guides : null,
    isLastChild: row.isLastChild,
    childCount: row.childCount,
    fields: ctx.fields,
    collapsed: row.collapsed,
    archived: index.isArchived(item.path),
    tasksDone: item.done,
    tasksTotal: item.total,
    overdue: item.overdue,
    members: linkedRefs(ctx.plugin.app, ref.teamMembers, ref.path),
    dueLabel: formatDateShort(item.latestDue),
    dueUrgency: dateUrgency(item.latestDue, item.overdue > 0),
    onToggleCollapsed: row.collapsible
      ? safeAsync(async () => {
          await ctx.plugin.toggleProjectCollapsed(item.path)
          ctx.redraw()
        })
      : undefined,
    onClick: safeAsync(() => ctx.openProject(item.path)),
    onMiddleClick: safeAsync(() => ctx.openProject(item.path, true)),
    onOpenOverview: safeAsync((inTab: boolean) => ctx.openOverview(item.path, inTab)),
    onContextMenu: (e) => openProjectContextMenu(ctx, ref, e),
    onActions: (e) => openProjectContextMenu(ctx, ref, e),
    onAddChild: () => openProjectCreate(ctx.plugin, item.path),
    onRename: async (title) => {
      const project = await ctx.plugin.store.loadProjectByPath(item.path)
      if (project && title !== project.title) await ctx.plugin.store.updateProject(project, { title })
      ctx.redraw()
    }
  })
  draggableProject(projectRow.el, ctx, item.path)
  dropTarget(projectRow.el, ctx, item.path, row.childCount > 0 && !row.collapsed)
}

/** The project being dragged, while a drag is on, and the projects under it, which it cannot go into. */
let dragged: string | null = null
let draggedBelow = new Set<string>()

const DROP_CLASSES = ['is-drop-target', 'is-drop-before', 'is-drop-after']

function clearDropMarks(el: HTMLElement): void {
  for (const cls of DROP_CLASSES) el.removeClass(cls)
}

function draggableProject(row: HTMLElement, ctx: ProjectListContext, path: string): void {
  row.draggable = true
  row.addEventListener('dragstart', (e) => {
    dragged = path
    draggedBelow = new Set(ctx.plugin.index.descendantRefs(path, true).map((ref) => ref.path))
    e.dataTransfer?.setData('text/plain', path)
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
    // A tick later, so the drag image is taken from the row before it fades.
    window.setTimeout(() => {
      if (dragged === path) row.addClass('is-dragging')
    }, 0)
  })
  row.addEventListener('dragend', () => {
    dragged = null
    row.removeClass('is-dragging')
    for (const el of Array.from(ctx.contentEl.querySelectorAll<HTMLElement>('.pm-project-row'))) clearDropMarks(el)
  })
}

/**
 * Where on a row the pointer is: the top and bottom quarter drop above and below it,
 * among its siblings, and the middle drops inside it. Without manual order the whole row is inside.
 */
type Zone = 'before' | 'after' | 'inside'

interface Placement {
  zone: Zone
  /** The project it goes under; null is the top level. */
  parent: string | null
  /** Its index among the parent's other sub-projects; null for inside, which appends. */
  at: number | null
}

function zoneAt(e: DragEvent, el: HTMLElement, ctx: ProjectListContext): Zone {
  if (!ctx.manualOrder) return 'inside'
  const rect = el.getBoundingClientRect()
  const y = (e.clientY - rect.top) / rect.height
  return y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside'
}

/** The projects at a level in tree order, archived ones included. */
function levelOf(ctx: ProjectListContext, parent: string | null): ProjectRef[] {
  const { index } = ctx.plugin
  return parent ? index.childRefs(parent, true) : index.rootRefs(true)
}

/**
 * Where the dragged project would go, or null when it can't: not into itself or anything
 * below it, and not inside the parent it already has. Below a row whose sub-projects show
 * is above its first sub-project, where the line is drawn.
 */
function placementFor(ctx: ProjectListContext, target: string, zone: Zone, open: boolean): Placement | null {
  const moving = dragged
  if (!moving || moving === target || draggedBelow.has(target)) return null
  const { index } = ctx.plugin
  if (zone === 'inside') {
    return (index.parentOf(moving)?.path ?? null) === target ? null : { zone, parent: target, at: null }
  }
  if (zone === 'after' && open) return { zone, parent: target, at: 0 }
  const parent = index.parentOf(target)?.path ?? null
  const at = levelOf(ctx, parent)
    .filter((ref) => ref.path !== moving)
    .findIndex((ref) => ref.path === target)
  return at < 0 ? null : { zone, parent, at: zone === 'after' ? at + 1 : at }
}

/** Takes a dropped project above, below or inside the row for `target`, per the zone under the pointer. */
function dropTarget(el: HTMLElement, ctx: ProjectListContext, target: string, open: boolean): void {
  el.addEventListener('dragover', (e) => {
    const placement = placementFor(ctx, target, zoneAt(e, el, ctx), open)
    clearDropMarks(el)
    if (!placement) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    el.addClass(placement.zone === 'inside' ? 'is-drop-target' : `is-drop-${placement.zone}`)
  })
  el.addEventListener('dragleave', (e) => {
    if (!(e.relatedTarget instanceof Node) || !el.contains(e.relatedTarget)) clearDropMarks(el)
  })
  el.addEventListener(
    'drop',
    safeAsync(async (e: DragEvent) => {
      e.preventDefault()
      clearDropMarks(el)
      const moving = dragged
      const placement = placementFor(ctx, target, zoneAt(e, el, ctx), open)
      if (!moving || !placement) return
      dragged = null
      await moveProject(ctx, moving, placement)
      ctx.redraw()
    })
  )
}

/** Writes the new parent when it changed, then the `order` numbers that put the project in its spot. */
async function moveProject(ctx: ProjectListContext, moving: string, { parent, at }: Placement): Promise<void> {
  const { index, store } = ctx.plugin
  const fromParent = index.parentOf(moving)?.path ?? null
  const full = levelOf(ctx, parent)
  const level = full.filter((ref) => ref.path !== moving)
  if (parent === fromParent && full.findIndex((ref) => ref.path === moving) === at) return
  if (parent !== fromParent) {
    const project = await store.loadProjectByPath(moving)
    if (!project) return
    await store.updateProject(project, { parentPath: parent ?? undefined })
  }
  if (at !== null) await store.setProjectOrders(placementOrders(level, moving, at))
  // Dropped inside: last among numbered sub-projects, or by title when none is numbered.
  else if (level.some((ref) => ref.order !== undefined)) {
    const numbered = level.filter((ref) => ref.order !== undefined).length
    await store.setProjectOrders(placementOrders(level, moving, numbered))
  } else if (index.projectRef(moving)?.order !== undefined) await store.setProjectOrders(new Map([[moving, null]]))
  // The new parent opens, so the project shows where it went.
  if (parent && ctx.plugin.settings.collapsedProjects.includes(parent)) await ctx.plugin.toggleProjectCollapsed(parent)
}

function openProjectContextMenu(ctx: ProjectListContext, ref: ProjectRef, e: MouseEvent): void {
  const menu = new Menu()
  menu.addItem((item) =>
    item
      .setTitle(t('project.openOverview'))
      .setIcon('file-text')
      .onClick(safeAsync(() => ctx.openOverview(ref.path)))
  )
  menu.addItem((item) =>
    item
      .setTitle(t('project.openTasks'))
      .setIcon('table')
      .onClick(safeAsync(() => ctx.plugin.router.openScope({ kind: 'project', path: ref.path })))
  )
  if (ctx.plugin.index.childRefs(ref.path).length) {
    menu.addItem((item) =>
      item
        .setTitle(t('project.openWithSubProjects'))
        .setIcon('layers')
        .onClick(safeAsync(() => ctx.plugin.router.openScope({ kind: 'subtree', path: ref.path })))
    )
  }
  menu.addItem((item) =>
    item
      .setTitle(t('commands.duplicateProject'))
      .setIcon('copy')
      .onClick(
        safeAsync(async () => {
          const project = await ctx.plugin.store.loadProjectByPath(ref.path)
          if (!project) return
          await ctx.plugin.duplicateProjectFlow(project)
        })
      )
  )
  menu.addItem((item) =>
    item
      .setTitle(t('project.edit'))
      .setIcon('settings')
      .onClick(safeAsync(() => ctx.plugin.router.openProjectEdit(ref.path)))
  )
  if (!ctx.plugin.index.isArchived(ref.path)) {
    menu.addItem((item) =>
      item
        .setTitle(t('project.archive'))
        .setIcon('archive')
        .onClick(safeAsync(() => ctx.plugin.setProjectArchived(ref.path, true)))
    )
  } else if (ref.archived) {
    menu.addItem((item) =>
      item
        .setTitle(t('project.unarchive'))
        .setIcon('archive-restore')
        .onClick(safeAsync(() => ctx.plugin.setProjectArchived(ref.path, false)))
    )
  }
  menu.addItem((item) =>
    item
      .setTitle(t('project.delete'))
      .setIcon('trash')
      .onClick(
        safeAsync(async () => {
          const project = await ctx.plugin.store.loadProjectByPath(ref.path)
          if (!project) return
          await ctx.plugin.store.deleteProject(project)
          ctx.redraw()
        })
      )
  )
  menu.showAtMouseEvent(e)
}
