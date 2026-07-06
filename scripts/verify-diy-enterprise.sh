#!/usr/bin/env bash
# HBC DIY Enterprise verify gate. Run after any upstream merge/rebase, before
# rebuilding/deploying docmost. Static checks by default; pass --runtime to also
# probe the running container. Exit non-zero on any failed check.
# See CUSTOMIZATIONS.md for the full DIY layer contract.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRV="$ROOT/apps/server/src"
fail=0
ok()   { printf '  \033[32mPASS\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=$((fail+1)); }

echo "== 1. Feature keys present in common/features.ts =="
for k in PAGE_PERMISSIONS API_KEYS MCP; do
  grep -q "$k:" "$SRV/common/features.ts" && ok "Feature.$k" || bad "Feature.$k missing (upstream renamed/removed?)"
done

echo "== 2. License bypass intact =="
LC="$SRV/integrations/environment/license-check.service.ts"
grep -q "HBC_UNLOCKED_FEATURES" "$LC" && ok "HBC_UNLOCKED_FEATURES present" || bad "bypass set lost in merge"
for k in PAGE_PERMISSIONS API_KEYS MCP; do
  grep -A6 "HBC_UNLOCKED_FEATURES = new Set" "$LC" | grep -q "$k" && ok "unlocks $k" || bad "no longer unlocks $k"
done

echo "== 3. Category-1 net-new modules present =="
for d in core/api-key core/mcp core/page-attribute core/page-clone \
         core/page/page-permission.controller.ts core/auth/services/ldap.service.ts \
         integrations/audit/audit.controller.ts; do
  [ -e "$SRV/$d" ] && ok "$d" || bad "$d missing (dropped in merge)"
done

echo "== 4. Net-new modules wired into the app =="
grep -q "ApiKeyModule"       "$SRV/app.module.ts" 2>/dev/null || grep -rq "ApiKeyModule" "$SRV/core/core.module.ts" 2>/dev/null && ok "ApiKeyModule wired" || bad "ApiKeyModule not imported"
grep -q "McpModule"          "$SRV/app.module.ts" 2>/dev/null || grep -rq "McpModule" "$SRV/core/core.module.ts" 2>/dev/null && ok "McpModule wired" || bad "McpModule not imported"
grep -rq "PageAttributeModule" "$SRV/core/page/page.module.ts" "$SRV/core/core.module.ts" "$SRV/app.module.ts" 2>/dev/null && ok "PageAttributeModule wired" || bad "PageAttributeModule not imported"
grep -rq "PageCloneModule"     "$SRV/core/page/page.module.ts" "$SRV/core/core.module.ts" "$SRV/app.module.ts" 2>/dev/null && ok "PageCloneModule wired" || bad "PageCloneModule not imported"

echo "== 5. Security fixes intact =="
grep -q "validateCanEditSpace" "$SRV/core/page-clone/page-clone.service.ts" && ok "page-clone target-space gate" || bad "page-clone space gate lost"
grep -q "checkEditPermission" "$SRV/core/page/page-permission.controller.ts" && ok "page-permission edit gate" || bad "page-permission gate lost"

echo "== 6. No unresolved conflict markers in DIY files =="
if grep -rlE '^(<<<<<<<|>>>>>>>|=======$)' "$SRV" >/dev/null 2>&1; then
  bad "conflict markers remain: $(grep -rlE '^(<<<<<<<|>>>>>>>)' "$SRV" | head -3 | tr '\n' ' ')"
else ok "no conflict markers"; fi

if [ "${1:-}" = "--runtime" ]; then
  echo "== 7. Runtime (container) =="
  H="${DOCMOST_HEALTH_URL:-http://192.168.1.247:7007/api/health}"
  B="${DOCMOST_BASE_URL:-http://192.168.1.247:7007}"
  [ "$(curl -sk -m8 -o /dev/null -w '%{http_code}' "$H")" = "200" ] && ok "health 200" || bad "health not 200"
  for ep in pages/permissions pages/attributes/search; do
    c=$(curl -sk -m8 -o /dev/null -w '%{http_code}' -X POST "$B/api/$ep" -H 'Content-Type: application/json' -d '{}')
    [ "$c" = "401" ] && ok "$ep guarded (401)" || bad "$ep returned $c (expected 401)"
  done
fi

echo
if [ "$fail" -eq 0 ]; then echo -e "\033[32mDIY GATE: PASS\033[0m"; exit 0
else echo -e "\033[31mDIY GATE: $fail FAILED\033[0m"; exit 1; fi
