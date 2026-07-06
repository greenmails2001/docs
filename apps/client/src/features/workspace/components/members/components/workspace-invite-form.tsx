import React from "react";
import { HbcWorkspaceInviteForm } from "@/custom/hbc/docmost/members/hbc-workspace-invite-form.tsx";

interface Props {
  onClose: () => void;
}

export function WorkspaceInviteForm({ onClose }: Props) {
  // N9-CUSTOM: HBC LDAP-backed member picker replaces the stock email invite form.
  return <HbcWorkspaceInviteForm onClose={onClose} />;
}
