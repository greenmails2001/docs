import React, { useState } from 'react';
import {
  Stack,
  Group,
  Text,
  TextInput,
  Select,
  ActionIcon,
  Badge,
  Tooltip,
  Button,
  Collapse,
  Box,
} from '@mantine/core';
import {
  IconPlus,
  IconTrash,
  IconTag,
  IconLink,
  IconChevronDown,
  IconChevronRight,
} from '@tabler/icons-react';
import {
  usePageAttributesQuery,
  useCreateAttributeMutation,
  useUpdateAttributeMutation,
  useDeleteAttributeMutation,
} from '../queries/attribute-query';
import { IPageAttribute } from '../types/attribute.types';

interface AttributePanelProps {
  pageId: string;
  readOnly?: boolean;
}

export default function AttributePanel({ pageId, readOnly }: AttributePanelProps) {
  const { data: attributes, isLoading } = usePageAttributesQuery(pageId);
  const createMutation = useCreateAttributeMutation();
  const updateMutation = useUpdateAttributeMutation(pageId);
  const deleteMutation = useDeleteAttributeMutation(pageId);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newType, setNewType] = useState<string>('label');
  const [newName, setNewName] = useState('');
  const [newValue, setNewValue] = useState('');
  const [expanded, setExpanded] = useState(true);

  const handleCreate = () => {
    if (!newName.trim()) return;
    createMutation.mutate(
      {
        pageId,
        type: newType as 'label' | 'relation',
        name: newName.trim(),
        value: newValue.trim() || undefined,
      },
      {
        onSuccess: () => {
          setNewName('');
          setNewValue('');
          setShowAddForm(false);
        },
      },
    );
  };

  const handleDelete = (attributeId: string) => {
    deleteMutation.mutate(attributeId);
  };

  if (isLoading) return null;
  if (!attributes?.length && readOnly) return null;

  return (
    <Box px="md" py="xs">
      <Group
        gap="xs"
        style={{ cursor: 'pointer' }}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <Text size="xs" fw={600} c="dimmed" tt="uppercase">
          Attributes
        </Text>
        {attributes?.length ? (
          <Badge size="xs" variant="light" color="gray">
            {attributes.length}
          </Badge>
        ) : null}
      </Group>

      <Collapse expanded={expanded}>
        <Stack gap={4} mt="xs">
          {attributes?.map((attr: IPageAttribute) => (
            <AttributeRow
              key={attr.id}
              attribute={attr}
              readOnly={readOnly || attr.isInherited}
              onDelete={handleDelete}
              onUpdate={(data) => updateMutation.mutate(data)}
            />
          ))}

          {!readOnly && !showAddForm && (
            <Button
              variant="subtle"
              size="xs"
              leftSection={<IconPlus size={14} />}
              onClick={() => setShowAddForm(true)}
              c="dimmed"
            >
              Add attribute
            </Button>
          )}

          {!readOnly && showAddForm && (
            <Box
              p="xs"
              style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 4 }}
            >
              <Stack gap="xs">
                <Group gap="xs">
                  <Select
                    size="xs"
                    w={100}
                    value={newType}
                    onChange={(v) => setNewType(v || 'label')}
                    data={[
                      { value: 'label', label: 'Label' },
                      { value: 'relation', label: 'Relation' },
                    ]}
                  />
                  <TextInput
                    size="xs"
                    placeholder="Name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    style={{ flex: 1 }}
                  />
                </Group>
                <TextInput
                  size="xs"
                  placeholder={newType === 'relation' ? 'Target page ID' : 'Value'}
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                />
                <Group gap="xs" justify="flex-end">
                  <Button size="xs" variant="subtle" onClick={() => setShowAddForm(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="xs"
                    onClick={handleCreate}
                    loading={createMutation.isPending}
                    disabled={!newName.trim()}
                  >
                    Add
                  </Button>
                </Group>
              </Stack>
            </Box>
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}

interface AttributeRowProps {
  attribute: IPageAttribute;
  readOnly?: boolean;
  onDelete: (id: string) => void;
  onUpdate: (data: { attributeId: string; name?: string; value?: string }) => void;
}

function AttributeRow({ attribute, readOnly, onDelete, onUpdate }: AttributeRowProps) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(attribute.value || '');

  const handleSave = () => {
    if (editValue !== attribute.value) {
      onUpdate({ attributeId: attribute.id, value: editValue });
    }
    setEditing(false);
  };

  return (
    <Group gap="xs" wrap="nowrap" py={2}>
      <Tooltip label={attribute.type === 'label' ? 'Label' : 'Relation'}>
        {attribute.type === 'label' ? (
          <IconTag size={14} color="var(--mantine-color-blue-5)" />
        ) : (
          <IconLink size={14} color="var(--mantine-color-violet-5)" />
        )}
      </Tooltip>

      <Text size="xs" fw={500} c="dimmed" w={80} truncate>
        {attribute.name}
      </Text>

      {editing ? (
        <TextInput
          size="xs"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={handleSave}
          onKeyDown={(e) => e.key === 'Enter' && handleSave()}
          style={{ flex: 1 }}
          autoFocus
        />
      ) : (
        <Text
          size="xs"
          style={{ flex: 1, cursor: readOnly ? 'default' : 'pointer' }}
          onClick={() => !readOnly && setEditing(true)}
          truncate
        >
          {attribute.value || '—'}
        </Text>
      )}

      {attribute.isInherited && (
        <Badge size="xs" variant="light" color="gray">
          inherited
        </Badge>
      )}

      {attribute.isInheritable && !attribute.isInherited && (
        <Badge size="xs" variant="dot" color="blue">
          inherits
        </Badge>
      )}

      {!readOnly && !attribute.isInherited && (
        <ActionIcon
          size="xs"
          variant="subtle"
          color="red"
          onClick={() => onDelete(attribute.id)}
        >
          <IconTrash size={12} />
        </ActionIcon>
      )}
    </Group>
  );
}
