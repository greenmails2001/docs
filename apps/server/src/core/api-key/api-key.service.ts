import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { TokenService } from '../auth/services/token.service';
import { UserRole } from '../../common/helpers/types/permission';
import { User } from '@docmost/db/types/entity.types';
import { JwtApiKeyPayload } from '../auth/dto/jwt-payload';
import { isUserDisabled } from '../../common/helpers';
import {
  ApiKeyIdDto,
  ApiKeyPaginationDto,
  CreateApiKeyDto,
  UpdateApiKeyDto,
} from './dto/api-key.dto';

const DEFAULT_LIMIT = 20;

function isWorkspaceAdmin(user: User) {
  return user.role === UserRole.ADMIN || user.role === UserRole.OWNER;
}

@Injectable()
export class ApiKeyService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly tokenService: TokenService,
  ) {}

  async list(user: User, workspaceId: string, dto: ApiKeyPaginationDto) {
    const adminView = dto.adminView === true;
    if (adminView && !isWorkspaceAdmin(user)) {
      throw new ForbiddenException();
    }

    const limit = Math.min(dto.limit ?? DEFAULT_LIMIT, 100);
    let query = this.db
      .selectFrom('apiKeys')
      .leftJoin('users as creator', 'creator.id', 'apiKeys.creatorId')
      .select([
        'apiKeys.id',
        'apiKeys.name',
        'apiKeys.creatorId',
        'apiKeys.workspaceId',
        'apiKeys.expiresAt',
        'apiKeys.lastUsedAt',
        'apiKeys.createdAt',
        'creator.id as creatorUserId',
        'creator.name as creatorName',
        'creator.email as creatorEmail',
        'creator.avatarUrl as creatorAvatarUrl',
      ])
      .where('apiKeys.workspaceId', '=', workspaceId)
      .where('apiKeys.deletedAt', 'is', null);

    if (!adminView) {
      query = query.where('apiKeys.creatorId', '=', user.id);
    }

    if (dto.cursor) {
      query = query.where('apiKeys.createdAt', '<', new Date(dto.cursor));
    }

    if (dto.beforeCursor) {
      query = query.where('apiKeys.createdAt', '>', new Date(dto.beforeCursor));
    }

    const rows = await query
      .orderBy('apiKeys.createdAt', dto.beforeCursor ? 'asc' : 'desc')
      .limit(limit + 1)
      .execute();

    const pageRows = rows.slice(0, limit);
    if (dto.beforeCursor) {
      pageRows.reverse();
    }

    return {
      items: pageRows.map((row) => ({
        id: row.id,
        name: row.name,
        creatorId: row.creatorId,
        workspaceId: row.workspaceId,
        expiresAt: row.expiresAt,
        lastUsedAt: row.lastUsedAt,
        createdAt: row.createdAt,
        creator: row.creatorUserId
          ? {
              id: row.creatorUserId,
              name: row.creatorName,
              email: row.creatorEmail,
              avatarUrl: row.creatorAvatarUrl,
            }
          : null,
      })),
      meta: {
        limit,
        hasNextPage: rows.length > limit && !dto.beforeCursor,
        hasPrevPage: !!dto.cursor || (rows.length > limit && !!dto.beforeCursor),
        nextCursor:
          pageRows.length > 0 && rows.length > limit
            ? pageRows[pageRows.length - 1].createdAt?.toISOString()
            : null,
        prevCursor:
          pageRows.length > 0 ? pageRows[0].createdAt?.toISOString() : null,
      },
    };
  }

  async create(user: User, workspaceId: string, dto: CreateApiKeyDto) {
    await this.ensureUserCanCreate(user, workspaceId);

    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date()) {
      throw new BadRequestException('Expiration date must be in the future');
    }

    const apiKey = await this.db
      .insertInto('apiKeys')
      .values({
        name: dto.name,
        creatorId: user.id,
        workspaceId,
        expiresAt,
      })
      .returning([
        'id',
        'name',
        'creatorId',
        'workspaceId',
        'expiresAt',
        'lastUsedAt',
        'createdAt',
      ])
      .executeTakeFirstOrThrow();

    const token = await this.tokenService.generateApiToken({
      apiKeyId: apiKey.id,
      user,
      workspaceId,
      expiresIn: expiresAt
        ? Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000))
        : undefined,
    });

    return {
      ...apiKey,
      token,
      creator: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
      },
    };
  }

  async update(user: User, workspaceId: string, dto: UpdateApiKeyDto) {
    const existing = await this.findOwnedOrAdminKey(
      dto.apiKeyId,
      user,
      workspaceId,
    );

    return this.db
      .updateTable('apiKeys')
      .set({ name: dto.name, updatedAt: new Date() })
      .where('id', '=', existing.id)
      .returning([
        'id',
        'name',
        'creatorId',
        'workspaceId',
        'expiresAt',
        'lastUsedAt',
        'createdAt',
      ])
      .executeTakeFirstOrThrow();
  }

  async revoke(user: User, workspaceId: string, dto: ApiKeyIdDto) {
    const existing = await this.findOwnedOrAdminKey(
      dto.apiKeyId,
      user,
      workspaceId,
    );

    await this.db
      .updateTable('apiKeys')
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where('id', '=', existing.id)
      .execute();
  }

  async validateApiKey(payload: JwtApiKeyPayload) {
    const row = await this.db
      .selectFrom('apiKeys')
      .innerJoin('users', 'users.id', 'apiKeys.creatorId')
      .innerJoin('workspaces', 'workspaces.id', 'apiKeys.workspaceId')
      .selectAll('apiKeys')
      .select([
        'users.id as userId',
        'users.name as userName',
        'users.email as userEmail',
        'users.avatarUrl as userAvatarUrl',
        'users.role as userRole',
        'users.workspaceId as userWorkspaceId',
        'users.deactivatedAt as userDeactivatedAt',
        'workspaces.id as workspaceId',
        'workspaces.name as workspaceName',
        'workspaces.hostname as workspaceHostname',
        'workspaces.settings as workspaceSettings',
        'workspaces.status as workspaceStatus',
        'workspaces.defaultSpaceId as workspaceDefaultSpaceId',
      ])
      .where('apiKeys.id', '=', payload.apiKeyId)
      .where('apiKeys.creatorId', '=', payload.sub)
      .where('apiKeys.workspaceId', '=', payload.workspaceId)
      .where('apiKeys.deletedAt', 'is', null)
      .executeTakeFirst();

    if (!row || (row.expiresAt && row.expiresAt < new Date())) {
      throw new UnauthorizedException('Invalid API key');
    }

    const user = {
      id: row.userId,
      name: row.userName,
      email: row.userEmail,
      avatarUrl: row.userAvatarUrl,
      role: row.userRole,
      workspaceId: row.userWorkspaceId,
      deactivatedAt: row.userDeactivatedAt,
    } as User;

    if (isUserDisabled(user)) {
      throw new UnauthorizedException('Invalid API key');
    }

    await this.db
      .updateTable('apiKeys')
      .set({ lastUsedAt: new Date(), updatedAt: new Date() })
      .where('id', '=', row.id)
      .execute();

    return {
      user,
      workspace: {
        id: row.workspaceId,
        name: row.workspaceName,
        hostname: row.workspaceHostname,
        settings: row.workspaceSettings,
        status: row.workspaceStatus,
        defaultSpaceId: row.workspaceDefaultSpaceId,
      },
    };
  }

  private async ensureUserCanCreate(user: User, workspaceId: string) {
    const workspace = await this.db
      .selectFrom('workspaces')
      .select('settings')
      .where('id', '=', workspaceId)
      .executeTakeFirst();

    const restrictToAdmins =
      (workspace?.settings as any)?.api?.restrictToAdmins === true;
    if (restrictToAdmins && !isWorkspaceAdmin(user)) {
      throw new ForbiddenException('API key creation is restricted to admins');
    }
  }

  private async findOwnedOrAdminKey(
    apiKeyId: string,
    user: User,
    workspaceId: string,
  ) {
    const existing = await this.db
      .selectFrom('apiKeys')
      .select(['id', 'creatorId', 'workspaceId'])
      .where('id', '=', apiKeyId)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    if (!existing) {
      throw new BadRequestException('API key not found');
    }

    if (existing.creatorId !== user.id && !isWorkspaceAdmin(user)) {
      throw new ForbiddenException();
    }

    return existing;
  }
}
