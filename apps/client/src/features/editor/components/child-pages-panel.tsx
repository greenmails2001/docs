import { useMemo } from "react";
import {
  Box,
  Group,
  Paper,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconFileDescription,
  IconFileCode,
  IconFolderFilled,
  IconMarkdown,
  IconChevronRight,
} from "@tabler/icons-react";
import { Link, useParams } from "react-router-dom";
import { useGetSidebarPagesQuery } from "@/features/page/queries/page-query";
import { sortPositionKeys } from "@/features/page/tree/utils/utils";
import { buildPageUrl } from "@/features/page/page.utils.ts";
import { useTranslation } from "react-i18next";

interface ChildPagesPanelProps {
  pageId: string;
}

function getPageIcon(title: string, hasChildren: boolean) {
  if (hasChildren) {
    return <IconFolderFilled size={20} color="var(--mantine-color-yellow-6)" />;
  }
  const ext = title?.split(".").pop()?.toLowerCase() || "";
  switch (ext) {
    case "md":
      return <IconMarkdown size={20} color="var(--mantine-color-blue-5)" />;
    case "html":
    case "htm":
      return <IconFileCode size={20} color="var(--mantine-color-orange-5)" />;
    default:
      return <IconFileDescription size={20} color="var(--mantine-color-gray-5)" />;
  }
}

export function ChildPagesPanel({ pageId }: ChildPagesPanelProps) {
  const { t } = useTranslation();
  const { spaceSlug } = useParams();

  const { data, isLoading } = useGetSidebarPagesQuery(
    pageId ? { pageId } : null,
  );

  const childPages = useMemo(() => {
    if (!data?.pages) return [];
    const allPages = data.pages.flatMap((page) => page.items);
    return sortPositionKeys(allPages);
  }, [data]);

  if (isLoading || childPages.length === 0) {
    return null;
  }

  return (
    <Box mt="xl" pb="xl">
      <Text size="xs" fw={600} c="dimmed" tt="uppercase" mb="sm" px={4}>
        {childPages.length} {t("sub-pages")}
      </Text>
      <Stack gap={2}>
        {childPages.map((page: any) => (
          <UnstyledButton
            key={page.id}
            component={Link}
            to={buildPageUrl(spaceSlug, page.slugId, page.title)}
            style={{ textDecoration: "none" }}
          >
            <Paper
              px="sm"
              py={8}
              radius="sm"
              style={{
                cursor: "pointer",
                transition: "background 150ms",
              }}
              styles={{
                root: {
                  "&:hover": {
                    backgroundColor: "var(--mantine-color-default-hover)",
                  },
                },
              }}
              className="child-page-item"
            >
              <Group gap="sm" wrap="nowrap">
                {page.icon ? (
                  <Text size="lg">{page.icon}</Text>
                ) : (
                  getPageIcon(page.title, page.hasChildren)
                )}
                <Box style={{ flex: 1, minWidth: 0 }}>
                  <Text size="sm" fw={500} lineClamp={1}>
                    {page.title || t("untitled")}
                  </Text>
                </Box>
                <IconChevronRight
                  size={14}
                  color="var(--mantine-color-dimmed)"
                />
              </Group>
            </Paper>
          </UnstyledButton>
        ))}
      </Stack>
    </Box>
  );
}
