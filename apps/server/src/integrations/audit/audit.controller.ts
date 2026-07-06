import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { UserRole } from '../../common/helpers/types/permission';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { AUDIT_SERVICE, IAuditService } from './audit.service';

type AuditQueryDto = {
  event?: string;
  resourceType?: string;
  actorId?: string;
  spaceId?: string;
  startDate?: string;
  endDate?: string;
  cursor?: string;
  limit?: number;
};

@UseGuards(JwtAuthGuard)
@Controller('audit')
export class AuditController {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post()
  async list(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: AuditQueryDto,
  ) {
    this.ensureOwner(user);
    const limit = Math.min(Math.max(Number(dto.limit ?? 50), 1), 100);

    let query = this.db
      .selectFrom('audit')
      .leftJoin('users as actor', 'actor.id', 'audit.actorId')
      .select([
        'audit.id',
        'audit.workspaceId',
        'audit.actorId',
        'audit.actorType',
        'audit.event',
        'audit.resourceType',
        'audit.resourceId',
        'audit.spaceId',
        'audit.changes',
        'audit.metadata',
        'audit.ipAddress',
        'audit.createdAt',
        'actor.id as actorUserId',
        'actor.name as actorName',
        'actor.email as actorEmail',
        'actor.avatarUrl as actorAvatarUrl',
      ])
      .where('audit.workspaceId', '=', workspace.id);

    if (dto.event) query = query.where('audit.event', '=', dto.event);
    if (dto.resourceType) query = query.where('audit.resourceType', '=', dto.resourceType);
    if (dto.actorId) query = query.where('audit.actorId', '=', dto.actorId);
    if (dto.spaceId) query = query.where('audit.spaceId', '=', dto.spaceId);
    if (dto.startDate) query = query.where('audit.createdAt', '>=', new Date(dto.startDate));
    if (dto.endDate) query = query.where('audit.createdAt', '<=', new Date(dto.endDate));
    if (dto.cursor) query = query.where('audit.createdAt', '<', new Date(dto.cursor));

    const rows = await query
      .orderBy('audit.createdAt', 'desc')
      .limit(limit + 1)
      .execute();

    const pageRows = rows.slice(0, limit);
    const resources = await this.resolveResources(workspace.id, pageRows);

    return {
      items: pageRows.map((row) => ({
        id: row.id,
        workspaceId: row.workspaceId,
        actorId: row.actorId,
        actorType: row.actorType,
        event: row.event,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        spaceId: row.spaceId,
        changes: row.changes,
        metadata: row.metadata,
        ipAddress: row.ipAddress,
        createdAt: row.createdAt,
        actor: row.actorUserId
          ? {
              id: row.actorUserId,
              name: row.actorName,
              email: row.actorEmail,
              avatarUrl: row.actorAvatarUrl,
            }
          : null,
        resource: row.resourceId ? resources.get(row.resourceId) ?? null : null,
      })),
      meta: {
        limit,
        hasNextPage: rows.length > limit,
        hasPrevPage: !!dto.cursor,
        nextCursor:
          pageRows.length > 0 && rows.length > limit
            ? pageRows[pageRows.length - 1].createdAt?.toISOString()
            : null,
        prevCursor: pageRows.length > 0 ? pageRows[0].createdAt?.toISOString() : null,
      },
    };
  }

  @HttpCode(HttpStatus.OK)
  @Post('retention')
  async getRetention(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    this.ensureOwner(user);
    const row = await this.db
      .selectFrom('workspaces')
      .select('auditRetentionDays')
      .where('id', '=', workspace.id)
      .executeTakeFirst();

    return { retentionDays: row?.auditRetentionDays ?? 365 };
  }

  @HttpCode(HttpStatus.OK)
  @Post('retention/update')
  async updateRetention(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: { auditRetentionDays?: number },
  ) {
    this.ensureOwner(user);
    const retentionDays = Math.max(1, Math.floor(Number(dto.auditRetentionDays ?? 365)));
    await this.auditService.updateRetention(workspace.id, retentionDays);
    return { retentionDays };
  }

  private ensureOwner(user: User) {
    if (user.role !== UserRole.OWNER) {
      throw new ForbiddenException();
    }
  }

  private async resolveResources(workspaceId: string, rows: any[]) {
    const map = new Map<string, any>();
    const resourceIds = [...new Set(rows.map((row) => row.resourceId).filter(Boolean))];
    if (resourceIds.length === 0) {
      return map;
    }

    const [pages, spaces, groups] = await Promise.all([
      this.db
        .selectFrom('pages')
        .select(['id', 'title as name', 'slugId'])
        .where('workspaceId', '=', workspaceId)
        .where('id', 'in', resourceIds)
        .execute(),
      this.db
        .selectFrom('spaces')
        .select(['id', 'name', 'slug'])
        .where('workspaceId', '=', workspaceId)
        .where('id', 'in', resourceIds)
        .execute(),
      this.db
        .selectFrom('groups')
        .select(['id', 'name'])
        .where('workspaceId', '=', workspaceId)
        .where('id', 'in', resourceIds)
        .execute(),
    ]);

    for (const item of [...pages, ...spaces, ...groups]) {
      map.set(item.id, item);
    }

    return map;
  }
}
