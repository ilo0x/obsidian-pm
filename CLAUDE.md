# dotxpm: instructions for Claude Code

dotxpm is Ilo's fork of dotpm. Read `HANDOFF.md` for the architecture, decisions and commands before changing code.

## Branches and PRs

- The working branch is **`main`**. Only Ilo pushes to it.
- Everyone else (Alexander) works on their own branch (`alex/<topic>`) and opens a PR into `main` on `ilo0x/obsidian-pm`. Always pass `--repo ilo0x/obsidian-pm --base main` to `gh pr create`; otherwise gh can pick the `upstream` repo (dotpm). On GitHub's website, check the PR's base repository too: it defaults to dotpm.
- Nothing goes upstream. Block pushes there per clone with `git remote set-url --push upstream no_push`.
- Before a commit: `pnpm check` and `pnpm test` pass.

## Pre-push hook

`.githooks/pre-push` runs `/simplify` headless over `origin/main...HEAD`. If `/simplify` edits files, the push stops: review the edits, commit them, and push again. Turn it on per clone with `git config core.hooksPath .githooks`. `SKIP_SIMPLIFY=1 git push` skips the simplify pass. Pushes run longer than the default Bash timeout, so give `git push` a 10-minute timeout.

## Vault

The plugin is installed in the Kunstlijn vault (`.obsidian/plugins/dotxpm/`) per machine, via the vault's `dotxpm-pull` skill or `VAULT_PATH=<vault> pnpm build`. The build files are not committed to the vault.
