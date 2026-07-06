import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PageAttributeRepo } from '@docmost/db/repos/page-attribute/page-attribute.repo';
import { BacklinkRepo } from '@docmost/db/repos/backlink/backlink.repo';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { PageAccessService } from '../page/page-access/page-access.service';
import {
  CreatePageAttributeDto,
  UpdatePageAttributeDto,
  SearchPageAttributesDto,
} from './dto/page-attribute.dto';
import { User, PageAttribute } from '@docmost/db/types/entity.types';
import { validate as isValidUUID } from 'uuid';

export interface PageAttributeWithInherited extends PageAttribute {
  isInherited?: boolean;
  inheritedFromPageId?: string;
}

@Injectable()
export class PageAttributeService {
  constructor(
    private readonly pageAttributeRepo: PageAttributeRepo,
    private readonly backlinkRepo: BacklinkRepo,
    private readonly pageRepo: PageRepo,
    private readonly pageAccessService: PageAccessService,
  ) {}

  async create(
    dto: CreatePageAttributeDto,
    user: User,
    workspaceId: string,
  ): Promise<PageAttribute> {
    const page = await this.pageRepo.findById(dto.pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }

    await this.pageAccessService.validateCanEdit(page, user);

    // Validate relation target exists
    if (dto.type === 'relation' && dto.value) {
      if (!isValidUUID(dto.value)) {
        throw new BadRequestException('Relation value must be a valid page UUID');
      }
      const targetPage = await this.pageRepo.findById(dto.value, { includeContent: false });
      if (!targetPage || targetPage.workspaceId !== workspaceId) {
        throw new BadRequestException('Relation target page not found');
      }
    }

    return this.pageAttributeRepo.insertAttribute({
      pageId: dto.pageId,
      type: dto.type,
      name: dto.name,
      value: dto.value ?? null,
      isInheritable: dto.isInheritable ?? false,
      position: dto.position ?? null,
      workspaceId,
    });
  }

  async update(
    dto: UpdatePageAttributeDto,
    user: User,
    workspaceId: string,
  ): Promise<PageAttribute> {
    const attribute = await this.pageAttributeRepo.findById(dto.attributeId);
    if (!attribute) {
      throw new NotFoundException('Attribute not found');
    }

    const page = await this.pageRepo.findById(attribute.pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }

    await this.pageAccessService.validateCanEdit(page, user);

    // Validate relation target if changing value on a relation attribute
    if (attribute.type === 'relation' && dto.value) {
      if (!isValidUUID(dto.value)) {
        throw new BadRequestException('Relation value must be a valid page UUID');
      }
      const targetPage = await this.pageRepo.findById(dto.value, { includeContent: false });
      if (!targetPage || targetPage.workspaceId !== workspaceId) {
        throw new BadRequestException('Relation target page not found');
      }
    }

    const updateData: Record<string, any> = {};
    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.value !== undefined) updateData.value = dto.value;
    if (dto.isInheritable !== undefined) updateData.isInheritable = dto.isInheritable;
    if (dto.position !== undefined) updateData.position = dto.position;

    const updated = await this.pageAttributeRepo.updateAttribute(
      dto.attributeId,
      updateData,
    );
    if (!updated) {
      throw new NotFoundException('Attribute not found');
    }
    return updated;
  }

  async delete(
    attributeId: string,
    user: User,
  ): Promise<void> {
    const attribute = await this.pageAttributeRepo.findById(attributeId);
    if (!attribute) {
      throw new NotFoundException('Attribute not found');
    }

    const page = await this.pageRepo.findById(attribute.pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }

    await this.pageAccessService.validateCanEdit(page, user);
    await this.pageAttributeRepo.deleteAttribute(attributeId);
  }

  async listForPage(
    pageId: string,
    includeInherited: boolean,
    user: User,
  ): Promise<PageAttributeWithInherited[]> {
    const page = await this.pageRepo.findById(pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }

    await this.pageAccessService.validateCanView(page, user);

    const directAttributes = await this.pageAttributeRepo.findByPageId(pageId);
    const result: PageAttributeWithInherited[] = directAttributes.map((attr) => ({
      ...attr,
      isInherited: false,
    }));

    if (!includeInherited) {
      return result;
    }

    // Walk up parent chain to collect inheritable attributes
    const directNames = new Set(
      directAttributes.map((a) => `${a.type}:${a.name}`),
    );
    let currentPageId = page.parentPageId;
    const visited = new Set<string>([pageId]);

    while (currentPageId && !visited.has(currentPageId)) {
      visited.add(currentPageId);
      const inheritableAttrs =
        await this.pageAttributeRepo.findInheritableByPageId(currentPageId);

      for (const attr of inheritableAttrs) {
        const key = `${attr.type}:${attr.name}`;
        if (!directNames.has(key)) {
          directNames.add(key);
          result.push({
            ...attr,
            isInherited: true,
            inheritedFromPageId: currentPageId,
          });
        }
      }

      const parentPage = await this.pageRepo.findById(currentPageId, {
        includeContent: false,
      });
      currentPageId = parentPage?.parentPageId ?? null;
    }

    return result;
  }

  async searchPages(
    dto: SearchPageAttributesDto,
    user: User,
    workspaceId: string,
  ): Promise<PageAttribute[]> {
    const attributes = await this.pageAttributeRepo.searchByAttribute(
      workspaceId,
      dto.name,
      dto.value,
    );

    // N9-CUSTOM: filter to attributes on pages the caller can view — the raw
    // search is workspace-wide and would otherwise leak restricted-space data.
    const viewable = new Map<string, boolean>();
    const result: PageAttribute[] = [];
    for (const attr of attributes) {
      let canView = viewable.get(attr.pageId);
      if (canView === undefined) {
        canView = false;
        const page = await this.pageRepo.findById(attr.pageId, {
          includeContent: false,
        });
        if (page && page.workspaceId === workspaceId) {
          try {
            await this.pageAccessService.validateCanView(page, user);
            canView = true;
          } catch {
            canView = false;
          }
        }
        viewable.set(attr.pageId, canView);
      }
      if (canView) result.push(attr);
    }
    return result;
  }

  async getRelationGraph(
    pageId: string,
    user: User,
    workspaceId: string,
    maxDepth: number = 3,
    includeBacklinks: boolean = true,
  ): Promise<{
    nodes: Array<{ id: string; title: string; icon: string | null; slugId: string }>;
    edges: Array<{ source: string; target: string; label: string; type: 'relation' | 'backlink' }>;
  }> {
    // C1 fix: validate access on starting page
    const startPage = await this.pageRepo.findById(pageId, { includeContent: false });
    if (!startPage || startPage.workspaceId !== workspaceId) {
      throw new NotFoundException('Page not found');
    }
    await this.pageAccessService.validateCanView(startPage, user);

    const nodes = new Map<string, { id: string; title: string; icon: string | null; slugId: string }>();
    const edges: Array<{ source: string; target: string; label: string; type: 'relation' | 'backlink' }> = [];
    const visited = new Set<string>();
    const queue: Array<{ id: string; depth: number }> = [{ id: pageId, depth: 0 }];
    const maxNodes = 200;

    while (queue.length > 0 && nodes.size < maxNodes) {
      const { id, depth } = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);

      const page = id === pageId ? startPage : await this.pageRepo.findById(id, { includeContent: false });
      if (!page || page.workspaceId !== workspaceId) continue;

      // N9-CUSTOM: enforce per-node view access. Skip inaccessible pages so we
      // neither expose their metadata nor traverse their relations.
      if (id !== pageId) {
        try {
          await this.pageAccessService.validateCanView(page, user);
        } catch {
          continue;
        }
      }

      nodes.set(id, {
        id,
        title: page.title || 'Untitled',
        icon: page.icon,
        slugId: page.slugId,
      });

      if (depth >= maxDepth) continue;

      // Fetch relations + backlinks in parallel per node
      const [outRelations, inRelations, backlinks] = await Promise.all([
        this.pageAttributeRepo.findRelationTargets(id),
        this.pageAttributeRepo.findRelationSources(id, workspaceId),
        includeBacklinks
          ? this.backlinkRepo.findByPageId(id, workspaceId)
          : Promise.resolve([]),
      ]);

      // Outgoing relations
      for (const rel of outRelations) {
        if (rel.value) {
          edges.push({ source: id, target: rel.value, label: rel.name, type: 'relation' });
          if (!visited.has(rel.value)) queue.push({ id: rel.value, depth: depth + 1 });
        }
      }

      // Incoming relations
      for (const rel of inRelations) {
        edges.push({ source: rel.pageId, target: id, label: rel.name, type: 'relation' });
        if (!visited.has(rel.pageId)) queue.push({ id: rel.pageId, depth: depth + 1 });
      }

      // Backlinks
      for (const bl of backlinks) {
        const source = (bl as any).sourcePageId ?? (bl as any).source_page_id;
        const target = (bl as any).targetPageId ?? (bl as any).target_page_id;
        if (source && target) {
          edges.push({ source, target, label: 'backlink', type: 'backlink' });
          const otherId = source === id ? target : source;
          if (!visited.has(otherId)) queue.push({ id: otherId, depth: depth + 1 });
        }
      }
    }

    // Deduplicate edges + drop any edge touching an inaccessible page
    // (N9-CUSTOM: source/target must both be present in the authorized node set).
    const edgeSet = new Set<string>();
    const uniqueEdges = edges.filter((e) => {
      if (!nodes.has(e.source) || !nodes.has(e.target)) return false;
      const key = `${e.source}->${e.target}:${e.label}`;
      if (edgeSet.has(key)) return false;
      edgeSet.add(key);
      return true;
    });

    return {
      nodes: Array.from(nodes.values()),
      edges: uniqueEdges,
    };
  }
}
