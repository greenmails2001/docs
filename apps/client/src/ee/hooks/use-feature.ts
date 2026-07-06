import { useAtom } from "jotai";
import { entitlementAtom } from "@/ee/entitlement/entitlement-atom";

// Features unlocked in HBC-Doc CE build (no enterprise license needed)
const HBC_UNLOCKED_FEATURES = [
  "page:permissions",
  "api:keys",
  "mcp",
  "audit:logs",
];

export const useHasFeature = (feature: string): boolean => {
  const [entitlements] = useAtom(entitlementAtom);

  // HBC-Doc: unlock specific features without enterprise license
  if (HBC_UNLOCKED_FEATURES.includes(feature)) {
    return true;
  }

  return entitlements?.features?.includes(feature) ?? false;
};
