export interface IPageAttribute {
  id: string;
  pageId: string;
  type: 'label' | 'relation';
  name: string;
  value: string | null;
  isInheritable: boolean;
  position: string | null;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
  isInherited?: boolean;
  inheritedFromPageId?: string;
}

export interface ICreatePageAttribute {
  pageId: string;
  type: 'label' | 'relation';
  name: string;
  value?: string;
  isInheritable?: boolean;
  position?: string;
}

export interface IUpdatePageAttribute {
  attributeId: string;
  name?: string;
  value?: string;
  isInheritable?: boolean;
  position?: string;
}

export interface IRelationGraphNode {
  id: string;
  title: string;
  icon: string | null;
  slugId: string;
}

export interface IRelationGraphEdge {
  source: string;
  target: string;
  label: string;
  type: 'relation' | 'backlink';
}

export interface IRelationGraph {
  nodes: IRelationGraphNode[];
  edges: IRelationGraphEdge[];
}
