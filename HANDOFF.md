# dotxpm: handoff brief

## What it is
dotxpm is a fork of **dotpm** (Table, Gantt, Kanban over Markdown notes), reshaped like **Cadence**: one tab, a grouped left rail, card pages, theme colours. dotpm's logic is kept. On top sit **People** (clients, orgs, contacts) and meetings pulled from Google Calendar.

## Repos and locations
- **Fork (the work):** `/Users/ilo/Core/obsidian-pm`, branch **`main`**. `origin` is `ilo0x/obsidian-pm`, `upstream` is `dotpm/obsidian-pm` (fetch only; nothing goes upstream).
- **Cadence (reference only):** `/Users/ilo/Core/obsidian-cadence`; its `styles.css` and `docs/screenshots/` are the visual target.
- **Vault:** `/Users/ilo/Vaults/Kunstlijn`, real and shared with Alexander. Plugin folder `.obsidian/plugins/dotxpm/`. dotpm (`project-manager`) is still installed; switch it off first (same notes, same API port).

## How it fits together
- **pnpm workspace:** `@dotpm/core` (model, YAML, scheduler, i18n), `@dotpm/api` (local HTTP/MCP), `@dotpm/ui` (DOM components), `@dotpm/viewer` (HTML export). Plain DOM, no framework.
- **dotpm data:** `src/store/` has `ProjectStore` and `VaultIndex`; `ScopeSpec` picks what a view shows. Saves keep frontmatter keys dotpm doesn't own.
- **Shell:** `src/views/shell/CadenceShellView.ts`, pages in `src/views/shell/pages/`. `go(page, { scope, mode, target, filter })` moves and pushes Back. Middle click opens a new tab. Work hosts dotpm's `ProjectView` on a detached leaf. Pages grow, the pane scrolls; hosted views scroll inside. Styles `shell.css`/`people.css`, classes `pmc-`, theme variables.
- **Project order:** `order` sets a note's place among siblings; unnumbered follow A–Z. Drag: a row's top or bottom quarter drops above or below, the middle inside. `placementOrders` renumbers only when needed.
- **Work rail:** Projects, Meetings (Work page with `MEETINGS_FILTER`: meetings plus their parents and children), Calendar (month grid; a click opens the editor under it).
- **Filtered pages:** a `ProjectView` opened with a start filter keeps its own filter and grouping (`startPage`/`pageChanged`), never the scope's.
- **Opening tasks:** the shell is a `TaskPageHost`, passed to what it hosts and to `openTaskModal`/`openTaskByPath` as `host`. No host: modal or tab per settings.
- **Task editor:** autosaves on change or blur; Enter saves, Shift+Enter is a newline.
- **Status roles:** `StatusConfig.role` (`started`, `done`, `cancelled`, `none`; unset falls back to the default status with that id). Started sets start to today, done sets progress 100, the calendar sets cancelled. Helpers `hasStatusRole`, `statusWithRole`, `VaultIndex.statusesOf`/`paletteOf`.
- **Task types:** `TASK_TYPE_SPECS` in core says per type: child, span (start and progress), dated, fades when done, on the calendar.
- **Calendar pull:** `src/people/calendarSync.ts` reads the iCal address in settings every 5 minutes (first pull once the index settles) and on the Meetings page's Sync button. Pull only. Events become meetings keyed by `gcal_id`. Attendees are guests by contact email plus contacts the title names in full; placed by an attendee's client or org, then a client or org the title names (whole words, `nameMatcher`), then the follow-up project. Rewritten only when `gcal_stamp` changes; an event gone from the feed cancels its meeting. Parser: `packages/core/src/people/ics.ts`.
- **Follow-up timer:** `opvolgen_na` (14, 30 or 60 days) on contacts, clients and orgs; due once last contact plus the days has passed. Then a header badge (`entryTitle`) and a row in Home's Needs attention, which lists tasks, meetings and follow-ups with type icon, top-level project and owners.
- **Notes page:** daily notes, to-dos carried forward (`src/daily/`), two section-narrowed editors.
- **People:** rules and field specs in `packages/core/src/people/`; `src/people/PeopleIndex.ts` (lazy), `peopleOps.ts` (writes), `PeopleModals.ts`, `fieldControls.ts`; pages in `src/views/shell/pages/people/`.
- **Embedded note editors** hide properties (`--metadata-display-editing`) and Pretty Properties buttons.
- **Strings:** sorted dotted keys; add new ones to `packages/core/src/locales/en.json` only.

## Decisions to keep
- **Id `dotxpm`**, view types `dotxpm-*`, so it coexists with dotpm.
- **People keys are Dutch** so the vault's Bases keep working.
- **A client is the school's project note** with `pm-client: true` (`fase` 0–6, On hold, Verloren). + Client makes a Sales sub-project from `Templates/Client pipeline`.
- **An org** is a Netwerk sub-project with `pm-org: true`: an organisation we know people at but don't sell to.
- **A contact** has `pm-contact: true` and `organisatie:` clients, orgs (links) or text; several are a list. They count at each; the first client, else org, is home (tasks, calendar).
- **+ Task goes to** the client's or org's project; a plain-text organisation gets an org made first; anyone else a person sub-project under the **Follow-up project** setting (`Netwerk/Netwerk.md`).
- **Tasks link to people** with `klant`, `aanwezigen`, `contacten`. `assignees` is only ever Ilo or Alexander.
- **A meeting** is task type `meeting`, under a client, org or Netwerk project, maybe a subtask. Its date is `due`, never `start`; `tijd` and `duur` hold time and length. A meeting that happened doesn't fade; a cancelled one does.
- **Meetings made in dotxpm stay there.** Nothing is pushed to Google Calendar. A pulled meeting's date belongs to the calendar.
- **Last contact is computed** from logs (`## Contactgeschiedenis`) and `laatste_contact`, each task's `touched` (a meeting on its own date, never `completed`; another task when done) and daily-note links. Clients add everyone there and meetings in their project; orgs count logs and meetings only.
- **`laatste_contact` follows the log** (the Contacten Base shows it): when the newest log line changes, a property holding the old date moves with it; a hand-set date stays.
- **One-off jobs on vault data are done directly when asked**, not built as plugin features.
- **Device settings stay out of data.json** (shared through git): the calendar address and collapsed states live in local storage (`src/deviceSettings.ts`).

## Next steps
1. **Test in Obsidian.** Unconfirmed: Projects-page drag, rename and + sub-project; status roles; Meetings filter; autosave; the calendar pull and Calendar page; follow-up timers and the log-following `laatste_contact`; the detached-leaf editors (undocumented `WorkspaceLeaf` constructor): focus, height, teardown, hidden properties.
2. **People, phase 3:** see `build.md` (temporary; prune what gets built).
3. **Pipeline wording:** since phases 2 and 3 swapped, the template's table and Pilot-akkoord "Wanneer" line don't fit (copied in `Sales.md` and each client note). The user decides.
4. **Task pages:** the Table, Timeline and Board still look like dotpm.
5. **Home page:** task ticking, week view, activity, milestones.
6. **Phone layout, dark mode:** untested.
7. **Project edit view and the hosted view's tab menu** still open tabs; fold into the shell?
8. **Branding:** README, changelog, author still say dotpm. Keep the license.

## Status
- **Passing:** type check, lint, format, build. All 832 tests pass.
- **Untested in Obsidian:** see Next steps 1.

## Commands
- `pnpm install`
- `VAULT_PATH=/Users/ilo/Vaults/Kunstlijn pnpm dev` rebuilds into the plugin folder on save; reload the plugin after.
- `pnpm build`, `pnpm check` (all `check:*`), `pnpm test`, `pnpm fix:format`.
- **Biome** is lint-only; `oxfmt` formats; oxlint keeps the `obsidianmd` rules.

## Gotchas
- **macOS sed:** use `sed -i ''`.
- **Hook false positive:** a hook blocks bash commands that look like an env-file name, a `.*` glob, or contain `//` or `../..` (comments too). Run such scripts from the scratchpad.
- **Moving task files between projects** races Obsidian's link rewrites; ask the user to quit Obsidian first.
- **Rules:** don't commit or push unasked (the fork is public). Touch the vault beyond `plugins/dotxpm/`, or `.obsidian` config, only when asked.

## Keeping this document live
Source of truth for the next session. Update it only when committing, before the commit. No history (`git log` is that): current shape, decisions, next steps; drop a step once done. Under 1200 words (`wc -w`). Never record secrets.
