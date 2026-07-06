import api from '@/lib/api-client';
import {
  IPageAttribute,
  ICreatePageAttribute,
  IUpdatePageAttribute,
  IRelationGraph,
} from '../types/attribute.types';

export async function listAttributes(
  pageId: string,
  includeInherited: boolean = true,
): Promise<IPageAttribute[]> {
  const req = await api.post<IPageAttribute[]>('/pages/attributes/list', {
    pageId,
    includeInherited,
  });
  return req.data;
}

export async function createAttribute(
  data: ICreatePageAttribute,
): Promise<IPageAttribute> {
  const req = await api.post<IPageAttribute>('/pages/attributes/create', data);
  return req.data;
}

export async function updateAttribute(
  data: IUpdatePageAttribute,
): Promise<IPageAttribute> {
  const req = await api.post<IPageAttribute>('/pages/attributes/update', data);
  return req.data;
}

export async function deleteAttribute(
  attributeId: string,
): Promise<void> {
  await api.post('/pages/attributes/delete', { attributeId });
}

export async function searchByAttribute(
  name: string,
  value?: string,
): Promise<IPageAttribute[]> {
  const req = await api.post<IPageAttribute[]>('/pages/attributes/search', {
    name,
    value,
  });
  return req.data;
}

export async function getRelationGraph(
  pageId: string,
  maxDepth?: number,
  includeBacklinks?: boolean,
): Promise<IRelationGraph> {
  const req = await api.post<IRelationGraph>('/pages/attributes/relation-graph', {
    pageId,
    maxDepth,
    includeBacklinks,
  });
  return req.data;
}
