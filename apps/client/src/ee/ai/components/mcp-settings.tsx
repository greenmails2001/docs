import {
  Anchor,
  Group,
  List,
  Text,
  Switch,
  TextInput,
  ActionIcon,
  Tooltip,
  Stack,
  Alert,
  Code,
  Divider,
} from "@mantine/core";
import { useAtom } from "jotai";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import React, { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { updateWorkspace } from "@/features/workspace/services/workspace-service.ts";
import { notifications } from "@mantine/notifications";
import { useHasFeature } from "@/ee/hooks/use-feature";
import { Feature } from "@/ee/features";
import { useUpgradeLabel } from "@/ee/hooks/use-upgrade-label";
import { getAppUrl } from "@/lib/config.ts";
import { IconCheck, IconCopy, IconInfoCircle } from "@tabler/icons-react";
import { CopyButton } from "@/components/common/copy-button.tsx";

export default function McpSettings() {
  const { t } = useTranslation();
  const [workspace, setWorkspace] = useAtom(workspaceAtom);
  const [checked, setChecked] = useState(workspace?.settings?.ai?.mcp);
  const hasAccess = useHasFeature(Feature.MCP);
  const upgradeLabel = useUpgradeLabel();

  const mcpUrl = `${getAppUrl()}/mcp`;
  const authHeader = "Authorization: Bearer YOUR_API_KEY";
  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        docmost: {
          command: "npx",
          args: [
            "-y",
            "mcp-remote",
            mcpUrl,
            "--header",
            authHeader,
          ],
        },
      },
    },
    null,
    2,
  );
  const claudeCodeCommand = `claude mcp add docmost -- npx -y mcp-remote ${mcpUrl} --header "${authHeader}"`;

  const handleChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.currentTarget.checked;
    try {
      const updatedWorkspace = await updateWorkspace({ mcpEnabled: value });
      setChecked(value);
      setWorkspace(updatedWorkspace);
    } catch (err) {
      notifications.show({
        message: err?.response?.data?.message,
        color: "red",
      });
    }
  };

  return (
    <Stack gap="lg">
      {!hasAccess && (
        <Alert icon={<IconInfoCircle />} title={upgradeLabel} color="blue">
          {t(
            "MCP is only available in the Docmost enterprise edition. Contact sales@docmost.com.",
          )}
        </Alert>
      )}

      <Group justify="space-between" wrap="nowrap" gap="xl">
        <div>
          <Text size="md">{t("Model Context Protocol (MCP)")}</Text>
          <Text size="sm" c="dimmed">
            {t(
              "Enable the MCP server to allow AI assistants and tools to interact with your workspace content.",
            )}{" "}
            <Trans
              i18nKey="View the <anchor>MCP documentation</anchor>."
              components={{
                anchor: <Anchor href="https://docmost.com/docs/user-guide/mcp" target="_blank" size="sm" />,
              }}
            />
          </Text>
        </div>

        <Tooltip label={upgradeLabel} disabled={hasAccess} refProp="rootRef">
          <Switch
            defaultChecked={checked}
            onChange={handleChange}
            disabled={!hasAccess}
          />
        </Tooltip>
      </Group>

      {checked && (
        <div>
          <Text size="sm" fw={500} mb={4}>
            {t("MCP Server URL")}
          </Text>
          <Group gap="xs">
            <TextInput value={mcpUrl} readOnly style={{ flex: 1 }} />
            <CopyButton value={mcpUrl} timeout={2000}>
              {({ copied, copy }) => (
                <Tooltip
                  label={copied ? t("Copied") : t("Copy")}
                  withArrow
                  position="right"
                >
                  <ActionIcon
                    color={copied ? "teal" : "gray"}
                    variant="subtle"
                    onClick={copy}
                  >
                    {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                  </ActionIcon>
                </Tooltip>
              )}
            </CopyButton>
          </Group>
          <Text size="sm" c="dimmed" mt="xs">
            {t(
              "Use your API key for authentication. You can manage API keys in your account settings.",
            )}
          </Text>

          <Divider my="md" />

          <div>
            <Text size="sm" fw={500} mb={4}>
              {t("Connection parameters")}
            </Text>
            <Stack gap="xs">
              <div>
                <Text size="xs" c="dimmed" mb={4}>
                  {t("HTTP header")}
                </Text>
                <Group gap="xs" align="flex-start">
                  <Code block style={{ flex: 1, whiteSpace: "pre-wrap" }}>
                    {authHeader}
                  </Code>
                  <CopyButton value={authHeader} timeout={2000}>
                    {({ copied, copy }) => (
                      <Tooltip label={copied ? t("Copied") : t("Copy")} withArrow>
                        <ActionIcon variant="subtle" onClick={copy}>
                          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </CopyButton>
                </Group>
              </div>

              <div>
                <Text size="xs" c="dimmed" mb={4}>
                  Claude Desktop
                </Text>
                <Group gap="xs" align="flex-start">
                  <Code block style={{ flex: 1, whiteSpace: "pre-wrap" }}>
                    {claudeDesktopConfig}
                  </Code>
                  <CopyButton value={claudeDesktopConfig} timeout={2000}>
                    {({ copied, copy }) => (
                      <Tooltip label={copied ? t("Copied") : t("Copy")} withArrow>
                        <ActionIcon variant="subtle" onClick={copy}>
                          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </CopyButton>
                </Group>
              </div>

              <div>
                <Text size="xs" c="dimmed" mb={4}>
                  Claude Code
                </Text>
                <Group gap="xs" align="flex-start">
                  <Code block style={{ flex: 1, whiteSpace: "pre-wrap" }}>
                    {claudeCodeCommand}
                  </Code>
                  <CopyButton value={claudeCodeCommand} timeout={2000}>
                    {({ copied, copy }) => (
                      <Tooltip label={copied ? t("Copied") : t("Copy")} withArrow>
                        <ActionIcon variant="subtle" onClick={copy}>
                          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </CopyButton>
                </Group>
              </div>

              <div>
                <Text size="xs" c="dimmed" mb={4}>
                  ChatGPT / custom MCP-compatible clients
                </Text>
                <Code block style={{ whiteSpace: "pre-wrap" }}>
                  {`Transport: HTTP\nURL: ${mcpUrl}\nHeader: ${authHeader}`}
                </Code>
              </div>
            </Stack>
          </div>

          <div>
            <Text size="sm" fw={500} mt="md" mb={4}>
              {t("Supported tools")}
            </Text>
            <List size="sm" spacing={2}>
              <List.Item>
                <Text size="sm" c="dimmed" span>
                  search_pages, get_page, create_page, update_page
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm" c="dimmed" span>
                  list_pages, list_child_pages, duplicate_page
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm" c="dimmed" span>
                  copy_page_to_space, move_page, move_page_to_space
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm" c="dimmed" span>
                  get_space, list_spaces, create_space, update_space
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm" c="dimmed" span>
                  get_comments, create_comment, update_comment
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm" c="dimmed" span>
                  search_attachments, list_workspace_members, get_current_user
                </Text>
              </List.Item>
            </List>
          </div>
        </div>
      )}
    </Stack>
  );
}
