import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { executeTx } from '@docmost/db/utils';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import SpaceAbilityFactory from '../casl/abilities/space-ability.factory';
import { SpaceCaslAction, SpaceCaslSubject } from '../casl/interfaces/space-ability.type';
import { InjectKysely } from 'nestjs-kysely';

@UseGuards(JwtAuthGuard)
@Controller('pages')
export class PagePermissionController {
  constructor(
    private readonly pagePermissionRepo: PagePermissionRepo,
    private readonly pageRepo: PageRepo,
    private readonly spaceAbility: SpaceAbilityFactory,
    @InjectKysely() private readonly db: KyselyDB,
  ) {}

  /**
   * Get page permission info (restriction status, user access level)
   */
  @HttpCode(HttpStatus.OK)
  @Post('permission-info')
  async getPermissionInfo(
    @Body() dto: { pageId: string },
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');
    if (page.workspaceId !== workspace.id) throw new ForbiddenException();

    const spaceAbility = await this.spaceAbility.createForUser(
      user,
      page.spaceId,
    );
    const canReadSpace = spaceAbility.can(
      SpaceCaslAction.Read,
      SpaceCaslSubject.Page,
    );

    const pageAccess =
      await this.pagePermissionRepo.findPageAccessByPageId(dto.pageId);
    const hasDirectRestriction = !!pageAccess;

    let hasInheritedRestriction = false;
    let inheritedFrom = undefined;
    if (!hasDirectRestriction && canReadSpace) {
      const ancestor =
        await this.pagePermissionRepo.findRestrictedAncestor(dto.pageId);
      if (ancestor) {
        hasInheritedRestriction = true;
        // ancestor returns { pageAccessId, pageId, accessLevel, depth }
        // Need to look up the page for slugId and title
        const ancestorPage = await this.pageRepo.findById(ancestor.pageId);
        if (ancestorPage) {
          inheritedFrom = {
            id: ancestorPage.id,
            slugId: ancestorPage.slugId,
            title: ancestorPage.title,
          };
        }
      }
    }

    const canView = await this.pagePermissionRepo.canUserAccessPage(
      user.id,
      dto.pageId,
    );
    const editResult = await this.pagePermissionRepo.canUserEditPage(
      user.id,
      dto.pageId,
    );
    const canEdit =
      typeof editResult === 'boolean' ? editResult : editResult?.canAccess;

    return {
      restrictionId: pageAccess?.id,
      hasDirectRestriction,
      hasInheritedRestriction,
      inheritedFrom,
      userAccess: {
        canView: canView || !hasDirectRestriction,
        canEdit: canEdit || !hasDirectRestriction,
        canManage: canEdit || !hasDirectRestriction,
      },
    };
  }

  /**
   * Restrict a page — only explicitly granted users/groups can access
   */
  @HttpCode(HttpStatus.OK)
  @Post('restrict')
  async restrictPage(
    @Body() dto: { pageId: string },
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');

    await this.checkEditPermission(user, page.spaceId);

    const existing =
      await this.pagePermissionRepo.findPageAccessByPageId(dto.pageId);
    if (existing) return existing;

    return executeTx(this.db, async (trx) => {
      const pageAccess = await this.pagePermissionRepo.insertPageAccess(
        {
          pageId: dto.pageId,
          workspaceId: workspace.id,
          spaceId: page.spaceId,
          creatorId: user.id,
          accessLevel: 'restricted',
        },
        trx,
      );

      await this.pagePermissionRepo.insertPagePermissions(
        [
          {
            pageAccessId: pageAccess.id,
            userId: user.id,
            role: 'writer',
            addedById: user.id,
          },
        ],
        trx,
      );

      return pageAccess;
    });
  }

  /**
   * Remove restriction — page goes back to space-level permissions
   */
  @HttpCode(HttpStatus.OK)
  @Post('remove-restriction')
  async removeRestriction(
    @Body() dto: { pageId: string },
    @AuthUser() user: User,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');

    await this.checkEditPermission(user, page.spaceId);
    await this.pagePermissionRepo.deletePageAccess(dto.pageId);
    return { success: true };
  }

  /**
   * Add permission for users/groups on a restricted page
   */
  @HttpCode(HttpStatus.OK)
  @Post('add-permission')
  async addPermission(
    @Body()
    dto: {
      pageId: string;
      role: 'reader' | 'writer';
      userIds?: string[];
      groupIds?: string[];
    },
    @AuthUser() user: User,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');

    await this.checkEditPermission(user, page.spaceId);

    const pageAccess =
      await this.pagePermissionRepo.findPageAccessByPageId(dto.pageId);
    if (!pageAccess) throw new BadRequestException('Page is not restricted');

    const permissions: any[] = [];
    for (const userId of dto.userIds || []) {
      permissions.push({
        pageAccessId: pageAccess.id,
        userId,
        role: dto.role,
        addedById: user.id,
      });
    }
    for (const groupId of dto.groupIds || []) {
      permissions.push({
        pageAccessId: pageAccess.id,
        groupId,
        role: dto.role,
        addedById: user.id,
      });
    }

    if (permissions.length > 0) {
      await this.pagePermissionRepo.insertPagePermissions(permissions);
    }

    return { success: true };
  }

  /**
   * Remove permission for users/groups
   */
  @HttpCode(HttpStatus.OK)
  @Post('remove-permission')
  async removePermission(
    @Body()
    dto: { pageId: string; userIds?: string[]; groupIds?: string[] },
    @AuthUser() user: User,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');

    await this.checkEditPermission(user, page.spaceId);

    if (dto.userIds?.length) {
      await this.pagePermissionRepo.deletePagePermissionsByUserIds(
        dto.pageId,
        dto.userIds,
      );
    }
    if (dto.groupIds?.length) {
      await this.pagePermissionRepo.deletePagePermissionsByGroupIds(
        dto.pageId,
        dto.groupIds,
      );
    }

    return { success: true };
  }

  /**
   * Update role for a user/group on a restricted page
   */
  @HttpCode(HttpStatus.OK)
  @Post('update-permission')
  async updatePermission(
    @Body()
    dto: {
      pageId: string;
      role: 'reader' | 'writer';
      userId?: string;
      groupId?: string;
    },
    @AuthUser() user: User,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');

    await this.checkEditPermission(user, page.spaceId);

    const pageAccess =
      await this.pagePermissionRepo.findPageAccessByPageId(dto.pageId);
    if (!pageAccess) throw new BadRequestException('Page is not restricted');

    await this.pagePermissionRepo.updatePagePermissionRole(
      pageAccess.id,
      dto.role,
      { userId: dto.userId, groupId: dto.groupId },
    );

    return { success: true };
  }

  /**
   * List permissions for a restricted page
   */
  @HttpCode(HttpStatus.OK)
  @Post('permissions')
  async listPermissions(
    @Body() dto: { pageId: string; cursor?: string },
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    const page = await this.pageRepo.findById(dto.pageId);
    if (!page) throw new BadRequestException('Page not found');
    if (page.workspaceId !== workspace.id) throw new ForbiddenException();

    await this.checkEditPermission(user, page.spaceId);

    const pageAccess =
      await this.pagePermissionRepo.findPageAccessByPageId(dto.pageId);
    if (!pageAccess) {
      return { items: [], meta: { hasNextPage: false, hasPrevPage: false } };
    }

    const pagination = new PaginationOptions();
    pagination.cursor = dto.cursor;
    return this.pagePermissionRepo.getPagePermissionsPaginated(
      pageAccess.id,
      pagination,
    );
  }

  private async checkEditPermission(user: User, spaceId: string) {
    const ability = await this.spaceAbility.createForUser(user, spaceId);
    if (ability.cannot(SpaceCaslAction.Edit, SpaceCaslSubject.Page)) {
      throw new ForbiddenException('You do not have edit permission');
    }
  }
}
