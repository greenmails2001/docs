# HBC DIY Enterprise — Customization Registry

> Docmost is a fork. Upstream `origin = docmost/docmost.git`; the real Enterprise
> Edition lives in a **private `apps/server/src/ee` git submodule** HBC cannot
> clone. HBC therefore reimplements the needed EE features in the **main repo**
> and unlocks them via a license bypass. This registry is the merge-safety
> contract: it classifies every HBC change so an upstream upgrade never silently
> breaks DIY enterprise.

Baseline: **docmost v0.70.3** (`origin/main` c9cdfa0f). HBC layer committed on
branch `hbc/docmost-authz-fix`.

## DIY unlock mechanism (the heart of it)

`apps/server/src/integrations/environment/license-check.service.ts` defines
`HBC_UNLOCKED_FEATURES` → `hasFeature()`/`resolveFeatures()` return true for these
regardless of license/ee submodule:

- `page:permissions`
- `api:keys`
- `mcp`

(`audit:logs` was intentionally removed to match runtime; re-add only with a rebuild.)

Runtime note: container runs `node dist/main` (compiled). Source edits require
`pnpm --filter ./apps/server run build` + `docker restart docmost` to take effect.

---

## Category 1 — NET-NEW files (merge-SAFE)

Upstream main repo does **not** ship these (kept in private ee/ submodule), so
they don't collide on merge. Verify they still compile against new upstream APIs.

### Feature: Page Permissions (`page:permissions`)
- `apps/server/src/core/page/page-permission.controller.ts` *(net-new inside upstream dir)*

### Feature: API Keys (`api:keys`)
- `apps/server/src/core/api-key/**` (controller, module, service, dto)

### Feature: MCP (`mcp`)
- `apps/server/src/core/mcp/**` (controller, module, service)

### Feature: Page Attributes
- `apps/server/src/core/page-attribute/**`, `database/repos/page-attribute/**`
- `apps/server/src/database/migrations/20260330T120000-page-attributes.ts`
- client: `apps/client/src/features/page-attribute/**`

### Feature: Page Clone
- `apps/server/src/core/page-clone/**`, `database/repos/page-clone/**`
- `apps/server/src/database/migrations/20260331T120000-page-clones.ts`

### Feature: LDAP auth
- `apps/server/src/core/auth/services/ldap.service.ts` (+ `.spec.ts`)
- `apps/server/src/core/auth/dto/ldap-directory.dto.ts`, `ldap-login.dto.ts`

### Feature: Audit
- `apps/server/src/integrations/audit/audit.controller.ts` *(net-new inside upstream dir)*

### Client custom overlay + misc
- `apps/client/src/custom/hbc/docmost/members/**` (LDAP member picker)
- `apps/client/src/features/editor/components/child-pages-panel.tsx`
- `Dockerfile.dev`

---

## Category 2 — MODIFIED upstream files (merge-DANGER)

These patch upstream files → conflicts wherever upstream also changed them across
the 141-commit gap. Each MUST be re-verified after merge. Wrap edits with
`N9-CUSTOM START/END` markers going forward.

### 🔴 DIY-CRITICAL (breaks enterprise features if lost)
| File | Why critical |
|---|---|
| `integrations/environment/license-check.service.ts` | The bypass itself. Exists upstream → **guaranteed conflict**. |
| `core/workspace/services/workspace.service.ts` | Consumes `hasFeature()` gates (mcp, api:keys, security). |
| `core/page/services/page.service.ts` | Page permission enforcement path. |
| `app.module.ts`, `core.module.ts`, `core/page/page.module.ts`, `integrations/audit/audit.module.ts` | Wire net-new modules into the app; if reverted, Category-1 modules silently unload. |
| `apps/client/src/ee/hooks/use-feature.ts` | Client-side feature gating (shows/hides DIY UI). |
| `apps/server/src/database/services/migration.service.ts` | `allowUnorderedMigrations: true` — HBC migrations (20260330/20260331) sort after some newer upstream ones; without this the server fails fast on any upstream upgrade. |
| `apps/client/src/ee/ai/components/mcp-settings.tsx` | MCP settings UI gate. |

### Auth / SSO (LDAP + OIDC integration)
- `core/auth/auth.controller.ts`, `auth.module.ts`, `strategies/jwt.strategy.ts`
- client: `features/auth/components/{auth-layout,login-form}.tsx`, `features/auth/services/auth-service.ts`

### Members / workspace (LDAP member picker wiring)
- client: `features/workspace/components/members/components/{workspace-invite-form,workspace-members-table}.tsx`
- client: `features/workspace/{queries/workspace-query.ts,services/workspace-service.ts,types/workspace.types.ts}`
- client: `features/space/components/multi-member-select.tsx`, `features/user/types/user.types.ts`

### DB layer
- `database/database.module.ts`, `database/repos/{backlink,user}/*.repo.ts`
- `database/types/{db.d.ts,entity.types.ts}` (regenerate after new migrations)

### UI / branding
- `apps/client/index.html`, `lib/config.ts`
- `components/layouts/global/{app-header,aside}.tsx`, `components/ui/error-404.tsx`
- `features/editor/full-editor.tsx`, `features/page/components/header/page-header-menu.tsx`
- `features/page/tree/{components/space-tree.tsx,styles/tree.module.css,utils/utils.ts}`
- `features/share/components/share-branding.tsx`

---

## DIY security backlog (confirmed, fix before/with upgrade)

Auth gaps in Category-1 DIY files (live in current dist). All need rebuild+restart
to take effect. Fix these into the forward-merged baseline so the new version
inherits them.

| # | File | Issue | Fix |
|---|---|---|---|
| ✅ | `core/page/page-permission.controller.ts` | IDOR `listPermissions` + cross-ws `getPermissionInfo` | FIXED (workspace check + checkEditPermission / Read gate) |
| 1 | `core/page-attribute/page-attribute.service.ts` `searchPages` | IDOR cross-space: no user/access filter | Pass `user`; filter results to pages in spaces user can view |
| 2 | `core/page-attribute/page-attribute.service.ts` graph traversal | Per-node access ignored | `validateCanView` each traversed page; skip + drop edges if denied |
| 3 | `core/page-clone/page-clone.service.ts` `clonePage` | Missing write check on target space (when no parentPageId) | `validateCanEdit` on target space whenever targetSpaceId set |

## v0.70.3 → v0.95.0 upgrade (rebase) — deferred re-apply

The HBC layer was rebased onto upstream `v0.95.0`. All conflicts resolved
preserving DIY. One customization was intentionally dropped to avoid a risky
780-line merge and must be re-applied later (NOT DIY-enterprise-critical):

- `apps/client/src/features/page/tree/components/space-tree.tsx` — took upstream
  version wholesale during rebase. Two consequences:
  - ✅ **RE-APPLIED (commit 250ad44e):** dynamic folder open/close + file-type
    node icons, now in `space-tree-row.tsx::NodeIcon` (v0.95 moved the node
    renderer there). Container nodes = animated folder; leaf notes = file-type
    icon; leaf categories keep explicit 📁 emoji (emoji overrides NodeIcon).
    See memory `feedback_fork_upstream_preserve_tree_icons`.
  - ⏳ Still deferred: the "Copy to space" context-menu entry that triggers
    page-clone. Page-clone backend + `copy-page-modal.tsx` still exist; only the
    tree-menu shortcut is absent. Re-add the menu item wired to CopyPageModal.

## Post-merge DIY verification gate

After any upstream merge, before deploy:
1. `common/features.ts` still defines `PAGE_PERMISSIONS`, `API_KEYS`, `MCP` keys.
2. `license-check.service.ts` still has `HBC_UNLOCKED_FEATURES` + returns true for the 3 keys.
3. Category-1 module dirs present AND still imported in `app.module.ts`/`core.module.ts`.
4. `pnpm --filter ./apps/server run build` succeeds (all Category-1 compiles vs new APIs).
5. Migrations run clean (`No pending database migrations` or applies page-attribute/page-clone).
6. Runtime: DIY endpoints reachable (401 without auth, function with auth); member picker live-searches LDAP.
