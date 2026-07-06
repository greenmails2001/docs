import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listAttributes,
  createAttribute,
  updateAttribute,
  deleteAttribute,
} from '../services/attribute-service';
import { ICreatePageAttribute, IUpdatePageAttribute } from '../types/attribute.types';
import { notifications } from '@mantine/notifications';

export function usePageAttributesQuery(pageId: string) {
  return useQuery({
    queryKey: ['page-attributes', pageId],
    queryFn: () => listAttributes(pageId),
    enabled: !!pageId,
    staleTime: 30 * 1000,
  });
}

export function useCreateAttributeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: ICreatePageAttribute) => createAttribute(data),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['page-attributes', variables.pageId] });
    },
    onError: (error: any) => {
      notifications.show({
        message: error?.response?.data?.message || 'Failed to create attribute',
        color: 'red',
      });
    },
  });
}

export function useUpdateAttributeMutation(pageId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: IUpdatePageAttribute) => updateAttribute(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['page-attributes', pageId] });
    },
    onError: (error: any) => {
      notifications.show({
        message: error?.response?.data?.message || 'Failed to update attribute',
        color: 'red',
      });
    },
  });
}

export function useDeleteAttributeMutation(pageId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (attributeId: string) => deleteAttribute(attributeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['page-attributes', pageId] });
    },
    onError: (error: any) => {
      notifications.show({
        message: error?.response?.data?.message || 'Failed to delete attribute',
        color: 'red',
      });
    },
  });
}
