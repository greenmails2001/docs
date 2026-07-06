import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PageCloneRepo } from '@docmost/db/repos/page-clone/page-clone.repo';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { SpaceRepo } from '@docmost/db/repos/space/space.repo';
import { PageAccessService } from '../page/page-access/page-access.service';
import { ClonePageDto, UnclonePageDto } from './dto/page-clone.dto';
import { User, PageClone } from '@docmost/db/types/entity.types';

@Injectable()
export class PageCloneService {
  constructor(
    private readonly pageCloneRepo: PageCloneRepo,
    private readonly spaceRepo: SpaceRepo,
    private readonly pageRepo: PageRepo,
    private readonly pageAccessService: PageAccessService,
  ) {}

  async clonePage(
    dto: ClonePageDto,
    user: User,
    workspaceId: string,
  ): Promise<PageClone> {
    // Validate source page exists
    const sourcePage = await this.pageRepo.findById(dto.pageId, { includeContent: false });
    if (!sourcePage) {
      throw new NotFoundException('Source page not found');
    }
    await this.pageAccessService.validateCanView(sourcePage, user);

    // C2 fix: validate spaceId belongs to authenticated workspace
    let targetSpaceId = sourcePage.spaceId;
    if (dto.spaceId) {
      const space = await this.spaceRepo.findById(dto.spaceId, workspaceId);
      if (!space || space.workspaceId !== workspaceId) {
        throw new BadRequestException('Target space not found in this workspace');
      }
      targetSpaceId = dto.spaceId;
    }

    // N9-CUSTOM: a clone creates a page in targetSpaceId, so the caller must
    // have write access to that space (viewing the source is not enough).
    await this.pageAccessService.validateCanEditSpace(targetSpaceId, user);

    // Validate target parent exists (if specified)
    if (dto.parentPageId) {
      const parentPage = await this.pageRepo.findById(dto.parentPageId, { includeContent: false });
      if (!parentPage) {
        throw new NotFoundException('Target parent page not found');
      }
      await this.pageAccessService.validateCanEdit(parentPage, user);

      // M3 fix: deep circular check — walk ancestor chain of parentPageId
      let ancestorId: string | null = dto.parentPageId;
      const seen = new Set<string>([dto.pageId]);
      while (ancestorId) {
        if (seen.has(ancestorId)) {
          throw new BadRequestException('Cannot clone a page under its own descendant');
        }
        seen.add(ancestorId);
        const ancestor = await this.pageRepo.findById(ancestorId, { includeContent: false });
        ancestorId = ancestor?.parentPageId ?? null;
      }
    }

    // Prevent duplicate clone to same parent
    const existingClones = await this.pageCloneRepo.findByPageId(dto.pageId);
    const alreadyCloned = existingClones.some(
      (c) => c.parentPageId === (dto.parentPageId ?? null),
    );
    if (alreadyCloned) {
      throw new BadRequestException('Page is already cloned to this location');
    }

    // Also check if this is the same as the primary parent
    if (sourcePage.parentPageId === (dto.parentPageId ?? null)) {
      throw new BadRequestException('Page already exists at this location (primary parent)');
    }

    return this.pageCloneRepo.insertClone({
      pageId: dto.pageId,
      parentPageId: dto.parentPageId ?? null,
      spaceId: targetSpaceId,
      position: dto.position ?? null,
      workspaceId,
      createdById: user.id,
    });
  }

  async unclonePage(
    dto: UnclonePageDto,
    user: User,
  ): Promise<{ deletedCloneId: string; remainingLocations: number }> {
    const clone = await this.pageCloneRepo.findById(dto.cloneId);
    if (!clone) {
      throw new NotFoundException('Clone not found');
    }

    // Check user can edit the page
    const page = await this.pageRepo.findById(clone.pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }
    await this.pageAccessService.validateCanEdit(page, user);

    await this.pageCloneRepo.deleteClone(dto.cloneId);

    // Count remaining locations (primary + other clones)
    const remainingClones = await this.pageCloneRepo.getCloneCount(clone.pageId);
    const remainingLocations = 1 + remainingClones; // 1 for primary parent

    return {
      deletedCloneId: dto.cloneId,
      remainingLocations,
    };
  }

  async listLocations(
    pageId: string,
    user: User,
  ): Promise<Array<{
    parentPageId: string | null;
    parentTitle: string | null;
    source: 'primary' | 'clone';
    cloneId?: string;
  }>> {
    const page = await this.pageRepo.findById(pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }
    await this.pageAccessService.validateCanView(page, user);

    const locations = await this.pageCloneRepo.getAllLocations(pageId);

    // Enrich with parent titles
    const enriched = await Promise.all(
      locations.map(async (loc) => {
        let parentTitle: string | null = null;
        if (loc.parentPageId) {
          const parent = await this.pageRepo.findById(loc.parentPageId, { includeContent: false });
          parentTitle = parent?.title ?? null;
        }
        return {
          ...loc,
          parentTitle,
        };
      }),
    );

    return enriched;
  }

  async getDeleteImpact(
    cloneId: string,
    user: User,
  ): Promise<{
    isClone: boolean;
    willDelete: boolean;
    remainingLocations: number;
    message: string;
  }> {
    const clone = await this.pageCloneRepo.findById(cloneId);
    if (!clone) {
      throw new NotFoundException('Clone not found');
    }

    const page = await this.pageRepo.findById(clone.pageId, { includeContent: false });
    if (!page) {
      throw new NotFoundException('Page not found');
    }
    await this.pageAccessService.validateCanView(page, user);

    const cloneCount = await this.pageCloneRepo.getCloneCount(clone.pageId);
    const totalLocations = 1 + cloneCount; // primary + clones

    return {
      isClone: true,
      willDelete: false, // removing a clone never deletes the page
      remainingLocations: totalLocations - 1,
      message: `This will remove the clone link. The page "${page.title || 'Untitled'}" will still exist in ${totalLocations - 1} other location(s).`,
    };
  }
}
