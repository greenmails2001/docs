import { Badge, Group, Text } from "@mantine/core";
import React from "react";
import { useTranslation } from "react-i18next";
import { IUser } from "@/features/user/types/user.types.ts";

interface Props {
  user: IUser;
}

export function HbcAdProfileCell({ user }: Props) {
  const { t } = useTranslation();
  const ldap = user.settings?.identity?.ldap;

  if (user.settings?.identity?.provider !== "ldap" || !ldap) {
    return (
      <Text fz="xs" c="dimmed">
        {t("Local account")}
      </Text>
    );
  }

  return (
    <div>
      <Group gap={4} mb={2}>
        <Badge size="xs" variant="light">
          LDAP
        </Badge>
        {ldap.username && (
          <Text fz="xs" fw={600}>
            {ldap.username}
          </Text>
        )}
      </Group>
      <Text fz="xs" lineClamp={1}>
        {[ldap.department, ldap.title].filter(Boolean).join(" / ") ||
          t("No AD role data")}
      </Text>
      <Text fz="xs" c="dimmed" lineClamp={1}>
        {[ldap.company, ldap.phone, user.email].filter(Boolean).join(" / ")}
      </Text>
      {(ldap.groups?.length ?? 0) > 0 && (
        <Text fz="xs" c="dimmed" lineClamp={1}>
          {ldap.groups.join(", ")}
        </Text>
      )}
    </div>
  );
}
