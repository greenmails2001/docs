import {
  Group,
  Box,
  Button,
  TagsInput,
  Select,
  SegmentedControl,
  MultiSelect,
  MultiSelectProps,
  Stack,
  Text,
  Badge,
} from "@mantine/core";
import React, { useEffect, useMemo, useState } from "react";
import { useDebouncedValue } from "@mantine/hooks";
import { MultiGroupSelect } from "@/features/group/components/multi-group-select.tsx";
import { UserRole } from "@/lib/types.ts";
import { userRoleData } from "@/features/workspace/types/user-role-data.ts";
import {
  useCreateInvitationMutation,
  useLdapDirectorySearchQuery,
  useProvisionLdapMembersMutation,
} from "@/features/workspace/queries/workspace-query.ts";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ILdapDirectoryUser } from "@/features/workspace/types/workspace.types.ts";

interface Props {
  onClose: () => void;
}

const renderLdapOption: MultiSelectProps["renderOption"] = ({ option }) => (
  <Stack gap={2}>
    <Group gap="xs" wrap="nowrap">
      <Text size="sm" fw={600} lineClamp={1}>
        {option.value}
      </Text>
      {option["displayName"] && (
        <Text size="sm" c="dimmed" lineClamp={1}>
          {option["displayName"]}
        </Text>
      )}
      {option["department"] && (
        <Badge size="xs" variant="light">
          {option["department"]}
        </Badge>
      )}
    </Group>
    <Text size="xs" c="dimmed" lineClamp={1}>
      {[option["email"], option["title"], option["company"], option["phone"]]
        .filter(Boolean)
        .join(" / ")}
    </Text>
  </Stack>
);

export function HbcWorkspaceInviteForm({ onClose }: Props) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"ldap" | "email">("ldap");
  const [emails, setEmails] = useState<string[]>([]);
  const [ldapSearch, setLdapSearch] = useState("");
  const [selectedLdapUsernames, setSelectedLdapUsernames] = useState<string[]>(
    [],
  );
  const [ldapOptionCache, setLdapOptionCache] = useState<any[]>([]);
  const [role, setRole] = useState<string | null>(UserRole.MEMBER);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const createInvitationMutation = useCreateInvitationMutation();
  const provisionLdapMembersMutation = useProvisionLdapMembersMutation();
  const navigate = useNavigate();
  const [debouncedLdapSearch] = useDebouncedValue(ldapSearch, 300);
  const normalizedLdapSearch = ldapSearch.trim();
  const normalizedDebouncedLdapSearch = debouncedLdapSearch.trim();
  const ldapQueryMatchesInput =
    normalizedDebouncedLdapSearch === normalizedLdapSearch;
  const shouldShowLdapResults =
    normalizedLdapSearch.length >= 2 && ldapQueryMatchesInput;
  const { data: ldapUsers, isFetching } =
    useLdapDirectorySearchQuery(debouncedLdapSearch);
  const ldapLoading =
    isFetching || (normalizedLdapSearch.length >= 2 && !ldapQueryMatchesInput);

  const ldapOptions = useMemo(
    () =>
      shouldShowLdapResults && ldapUsers
        ? ldapUsers.items.map((user: ILdapDirectoryUser) => ({
            value: user.username,
            label: user.username,
            displayName: user.displayName,
            email: user.email,
            department: user.department,
            title: user.title,
            phone: user.phone,
            company: user.company,
            groups: user.groups,
          }))
        : [],
    [ldapUsers, shouldShowLdapResults],
  );

  useEffect(() => {
    if (!shouldShowLdapResults || ldapOptions.length === 0) return;
    setLdapOptionCache((current) => {
      const next = new Map(current.map((item) => [item.value, item]));
      ldapOptions.forEach((item) => next.set(item.value, item));
      return Array.from(next.values());
    });
  }, [ldapOptions, shouldShowLdapResults]);

  const selectedLdapUsers = ldapOptionCache.filter((user) =>
    selectedLdapUsernames.includes(user.value),
  );
  const visibleLdapOptions = Array.from(
    new Map(
      [...selectedLdapUsers, ...ldapOptions].map((item) => [item.value, item]),
    ).values(),
  );

  async function handleSubmit() {
    if (mode === "ldap") {
      await provisionLdapMembersMutation.mutateAsync({
        usernames: selectedLdapUsernames,
        role: role.toLowerCase(),
        groupIds: groupIds,
      });
      onClose();
      return;
    }

    const validEmails = emails.filter((email) => {
      const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      return regex.test(email);
    });

    await createInvitationMutation.mutateAsync({
      role: role.toLowerCase(),
      emails: validEmails,
      groupIds: groupIds,
    });

    onClose();
    navigate("?tab=invites");
  }

  return (
    <Box maw="500" mx="auto">
      <SegmentedControl
        fullWidth
        value={mode}
        onChange={(value) => setMode(value as "ldap" | "email")}
        data={[
          { label: t("LDAP directory"), value: "ldap" },
          { label: t("Email invite"), value: "email" },
        ]}
      />

      {mode === "ldap" ? (
        <>
          <MultiSelect
            mt="sm"
            data={visibleLdapOptions}
            value={selectedLdapUsernames}
            renderOption={renderLdapOption}
            hidePickedOptions
            maxDropdownHeight={320}
            label={t("Add by sAMAccountName")}
            placeholder={t("Search username, name, email, department")}
            searchable
            searchValue={ldapSearch}
            onSearchChange={setLdapSearch}
            onChange={setSelectedLdapUsernames}
            filter={({ options }) => options}
            clearable
            variant="filled"
            nothingFoundMessage={
              normalizedLdapSearch.length < 2
                ? t("Type at least 2 characters")
                : ldapLoading
                  ? t("Searching LDAP directory")
                : t("No LDAP user found")
            }
            maxValues={50}
            comboboxProps={{ withinPortal: true }}
            disabled={provisionLdapMembersMutation.isPending}
            rightSection={ldapLoading ? undefined : null}
          />

          {selectedLdapUsers.length > 0 && (
            <Stack mt="sm" gap="xs">
              {selectedLdapUsers.map((user) => (
                <Box key={user.value}>
                  <Group gap="xs">
                    <Text size="sm" fw={600}>
                      {user.value}
                    </Text>
                    {user.displayName && (
                      <Text size="sm" c="dimmed">
                        {user.displayName}
                      </Text>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed">
                    {[
                      user.email,
                      user.department,
                      user.title,
                      user.company,
                      user.phone,
                    ]
                      .filter(Boolean)
                      .join(" / ")}
                  </Text>
                </Box>
              ))}
            </Stack>
          )}
        </>
      ) : (
        <TagsInput
          mt="sm"
          description={t(
            "Enter valid email addresses separated by comma or space max_50",
          )}
          label={t("Invite by email")}
          placeholder={t("enter valid emails addresses")}
          variant="filled"
          splitChars={[",", " "]}
          maxDropdownHeight={200}
          maxTags={50}
          onChange={setEmails}
        />
      )}

      <Select
        mt="sm"
        description={t("Select role to assign to all invited members")}
        label={t("Select role")}
        placeholder={t("Choose a role")}
        variant="filled"
        data={userRoleData
          .filter((role) => role.value !== UserRole.OWNER)
          .map((role) => ({
            ...role,
            label: t(`${role.label}`),
            description: t(`${role.description}`),
          }))}
        defaultValue={UserRole.MEMBER}
        allowDeselect={false}
        checkIconPosition="right"
        onChange={(value) => setRole(value)}
      />

      <MultiGroupSelect
        mt="sm"
        description={t(
          "Invited members will be granted access to spaces the groups can access",
        )}
        label={t("Add to groups")}
        onChange={setGroupIds}
      />

      <Group justify="flex-end" mt="md">
        <Button
          onClick={handleSubmit}
          loading={
            createInvitationMutation.isPending ||
            provisionLdapMembersMutation.isPending
          }
          disabled={mode === "ldap" && selectedLdapUsernames.length === 0}
        >
          {mode === "ldap" ? t("Add members") : t("Send invitation")}
        </Button>
      </Group>
    </Box>
  );
}
