import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import slugify from '@sindresorhus/slugify';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import {
  SpaceRole,
  SpaceVisibility,
  UserRole,
} from '../../common/helpers/types/permission';
import { generateSlugId } from '../../common/helpers';

type ToolHandlerContext = {
  user: User;
  workspace: Workspace;
  args: Record<string, any>;
};

type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
  handler: (ctx: ToolHandlerContext) => Promise<any>;
};

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function limit(value: unknown) {
  const parsed = Number(value ?? DEFAULT_LIMIT);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

function requireString(args: Record<string, any>, key: string) {
  const value = args?.[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BadRequestException(`${key} is required`);
  }
  return value.trim();
}

function simpleDoc(text: string) {
  const trimmed = text?.trim();
  return {
    type: 'doc',
    content: trimmed
      ? [{ type: 'paragraph', content: [{ type: 'text', text: trimmed }] }]
      : [{ type: 'paragraph' }],
  };
}

function plainText(content: unknown) {
  if (typeof content === 'string') {
    return content;
  }
  return JSON.stringify(content ?? '');
}

function isWorkspaceAdmin(user: User) {
  return user.role === UserRole.ADMIN || user.role === UserRole.OWNER;
}

@Injectable()
export class McpService {
  private readonly tools: ToolDefinition[];

  constructor(@InjectKysely() private readonly db: KyselyDB) {
    this.tools = [
      this.tool('search_pages', 'Search for pages by keyword.', {
        query: { type: 'string' },
        limit: { type: 'number' },
      }, this.searchPages),
      this.tool('get_page', 'Get the content of a specific page.', {
        pageId: { type: 'string' },
      }, this.getPage),
      this.tool('create_page', 'Create a new page in a space.', {
        spaceId: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        parentPageId: { type: 'string' },
      }, this.createPage),
      this.tool('update_page', "Update an existing page's title or content.", {
        pageId: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        operation: { type: 'string', enum: ['replace', 'append', 'prepend'] },
      }, this.updatePage),
      this.tool('list_pages', 'List recent pages in a space.', {
        spaceId: { type: 'string' },
        limit: { type: 'number' },
      }, this.listPages),
      this.tool('list_child_pages', 'List child pages of a specific page.', {
        pageId: { type: 'string' },
        limit: { type: 'number' },
      }, this.listChildPages),
      this.tool('duplicate_page', 'Duplicate a page within its space.', {
        pageId: { type: 'string' },
        title: { type: 'string' },
      }, this.duplicatePage),
      this.tool('copy_page_to_space', 'Copy a page to a different space.', {
        pageId: { type: 'string' },
        spaceId: { type: 'string' },
        title: { type: 'string' },
      }, this.copyPageToSpace),
      this.tool('move_page', 'Move a page to a different parent page.', {
        pageId: { type: 'string' },
        parentPageId: { type: 'string' },
      }, this.movePage),
      this.tool('move_page_to_space', 'Move a page to a different space.', {
        pageId: { type: 'string' },
        spaceId: { type: 'string' },
      }, this.movePageToSpace),
      this.tool('get_space', 'Get details of a specific space.', {
        spaceId: { type: 'string' },
      }, this.getSpace),
      this.tool('list_spaces', 'List all spaces you have access to.', {
        limit: { type: 'number' },
      }, this.listSpaces),
      this.tool('create_space', 'Create a new space.', {
        name: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
      }, this.createSpace),
      this.tool('update_space', "Update a space's name or description.", {
        spaceId: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
      }, this.updateSpace),
      this.tool('get_comments', 'Get comments on a page.', {
        pageId: { type: 'string' },
        limit: { type: 'number' },
      }, this.getComments),
      this.tool('create_comment', 'Add a comment to a page.', {
        pageId: { type: 'string' },
        content: { type: 'string' },
      }, this.createComment),
      this.tool('update_comment', 'Update an existing comment.', {
        commentId: { type: 'string' },
        content: { type: 'string' },
      }, this.updateComment),
      this.tool('search_attachments', 'Search for file attachments across the workspace.', {
        query: { type: 'string' },
        limit: { type: 'number' },
      }, this.searchAttachments),
      this.tool('list_workspace_members', 'List members of the workspace.', {
        query: { type: 'string' },
        limit: { type: 'number' },
      }, this.listWorkspaceMembers),
      this.tool('get_current_user', 'Get details of the authenticated user.', {}, this.getCurrentUser),
    ];
  }

  listTools() {
    return this.tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema: {
        type: 'object',
        properties: inputSchema,
      },
    }));
  }

  async callTool(user: User, workspace: Workspace, name: string, args: Record<string, any>) {
    const tool = this.tools.find((item) => item.name === name);
    if (!tool) {
      throw new NotFoundException(`Unknown tool: ${name}`);
    }
    return tool.handler({ user, workspace, args: args ?? {} });
  }

  private tool(
    name: string,
    description: string,
    inputSchema: Record<string, any>,
    handler: ToolDefinition['handler'],
  ): ToolDefinition {
    return { name, description, inputSchema, handler: handler.bind(this) };
  }

  private async searchPages({ user, workspace, args }: ToolHandlerContext) {
    const query = requireString(args, 'query');
    const rows = await this.db
      .selectFrom('pages')
      .innerJoin('spaces', 'spaces.id', 'pages.spaceId')
      .select([
        'pages.id',
        'pages.title',
        'pages.slugId',
        'pages.spaceId',
        'pages.parentPageId',
        'pages.textContent',
        'pages.updatedAt',
        'spaces.name as spaceName',
      ])
      .where('pages.workspaceId', '=', workspace.id)
      .where('pages.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('pages.title', 'ilike', `%${query}%`),
          eb('pages.textContent', 'ilike', `%${query}%`),
        ]),
      )
      .where((eb) => this.accessibleSpacePredicate(eb, user))
      .orderBy('pages.updatedAt', 'desc')
      .limit(limit(args.limit))
      .execute();

    return rows.map((row) => ({
      ...row,
      textContent: row.textContent?.slice(0, 500) ?? null,
    }));
  }

  private async getPage({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanReadSpace(user, page.spaceId, workspace.id);
    return page;
  }

  private async createPage({ user, workspace, args }: ToolHandlerContext) {
    const spaceId = requireString(args, 'spaceId');
    await this.ensureCanWriteSpace(user, spaceId, workspace.id);

    if (args.parentPageId) {
      const parent = await this.findPage(String(args.parentPageId), workspace.id);
      if (parent.spaceId !== spaceId) {
        throw new BadRequestException('parentPageId must be in the target space');
      }
    }

    const content = simpleDoc(plainText(args.content ?? ''));
    return this.db
      .insertInto('pages')
      .values({
        title: args.title ? String(args.title) : 'Untitled',
        slugId: generateSlugId(),
        parentPageId: args.parentPageId ? String(args.parentPageId) : null,
        spaceId,
        workspaceId: workspace.id,
        creatorId: user.id,
        lastUpdatedById: user.id,
        content,
        textContent: plainText(args.content ?? ''),
      })
      .returning([
        'id',
        'title',
        'slugId',
        'spaceId',
        'parentPageId',
        'createdAt',
        'updatedAt',
      ])
      .executeTakeFirstOrThrow();
  }

  private async updatePage({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanWriteSpace(user, page.spaceId, workspace.id);

    const update: Record<string, any> = {
      lastUpdatedById: user.id,
      updatedAt: new Date(),
    };

    if (typeof args.title === 'string') {
      update.title = args.title;
    }
    if (typeof args.content !== 'undefined') {
      const incoming = plainText(args.content);
      const previous = page.textContent ?? '';
      const operation = args.operation ?? 'replace';
      const nextText =
        operation === 'append'
          ? `${previous}\n${incoming}`.trim()
          : operation === 'prepend'
            ? `${incoming}\n${previous}`.trim()
            : incoming;
      update.textContent = nextText;
      update.content = simpleDoc(nextText);
    }

    return this.db
      .updateTable('pages')
      .set(update)
      .where('id', '=', page.id)
      .returning([
        'id',
        'title',
        'slugId',
        'spaceId',
        'parentPageId',
        'textContent',
        'updatedAt',
      ])
      .executeTakeFirstOrThrow();
  }

  private async listPages({ user, workspace, args }: ToolHandlerContext) {
    const spaceId = requireString(args, 'spaceId');
    await this.ensureCanReadSpace(user, spaceId, workspace.id);
    return this.db
      .selectFrom('pages')
      .select([
        'id',
        'title',
        'slugId',
        'spaceId',
        'parentPageId',
        'updatedAt',
      ])
      .where('workspaceId', '=', workspace.id)
      .where('spaceId', '=', spaceId)
      .where('deletedAt', 'is', null)
      .orderBy('updatedAt', 'desc')
      .limit(limit(args.limit))
      .execute();
  }

  private async listChildPages({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanReadSpace(user, page.spaceId, workspace.id);
    return this.db
      .selectFrom('pages')
      .select(['id', 'title', 'slugId', 'spaceId', 'parentPageId', 'updatedAt'])
      .where('workspaceId', '=', workspace.id)
      .where('parentPageId', '=', page.id)
      .where('deletedAt', 'is', null)
      .orderBy('position', 'asc')
      .limit(limit(args.limit))
      .execute();
  }

  private async duplicatePage({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanWriteSpace(user, page.spaceId, workspace.id);
    return this.copyPage(user, workspace.id, page, page.spaceId, args.title);
  }

  private async copyPageToSpace({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    const spaceId = requireString(args, 'spaceId');
    await this.ensureCanReadSpace(user, page.spaceId, workspace.id);
    await this.ensureCanWriteSpace(user, spaceId, workspace.id);
    return this.copyPage(user, workspace.id, page, spaceId, args.title);
  }

  private async movePage({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanWriteSpace(user, page.spaceId, workspace.id);
    let parentPageId: string | null = null;
    if (args.parentPageId) {
      const parent = await this.findPage(String(args.parentPageId), workspace.id);
      if (parent.spaceId !== page.spaceId) {
        throw new BadRequestException('parentPageId must be in the same space');
      }
      parentPageId = parent.id;
    }
    return this.db
      .updateTable('pages')
      .set({ parentPageId, updatedAt: new Date(), lastUpdatedById: user.id })
      .where('id', '=', page.id)
      .returning(['id', 'title', 'slugId', 'spaceId', 'parentPageId', 'updatedAt'])
      .executeTakeFirstOrThrow();
  }

  private async movePageToSpace({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    const spaceId = requireString(args, 'spaceId');
    await this.ensureCanWriteSpace(user, page.spaceId, workspace.id);
    await this.ensureCanWriteSpace(user, spaceId, workspace.id);
    return this.db
      .updateTable('pages')
      .set({
        spaceId,
        parentPageId: null,
        updatedAt: new Date(),
        lastUpdatedById: user.id,
      })
      .where('id', '=', page.id)
      .returning(['id', 'title', 'slugId', 'spaceId', 'parentPageId', 'updatedAt'])
      .executeTakeFirstOrThrow();
  }

  private async getSpace({ user, workspace, args }: ToolHandlerContext) {
    const space = await this.findSpace(requireString(args, 'spaceId'), workspace.id);
    await this.ensureCanReadSpace(user, space.id, workspace.id);
    return space;
  }

  private async listSpaces({ user, workspace, args }: ToolHandlerContext) {
    return this.db
      .selectFrom('spaces')
      .select(['id', 'name', 'slug', 'description', 'visibility', 'updatedAt'])
      .where('workspaceId', '=', workspace.id)
      .where('deletedAt', 'is', null)
      .where((eb) => this.accessibleSpacePredicate(eb, user))
      .orderBy('name', 'asc')
      .limit(limit(args.limit))
      .execute();
  }

  private async createSpace({ user, workspace, args }: ToolHandlerContext) {
    this.ensureWorkspaceAdmin(user);
    const name = requireString(args, 'name');
    const slug = (args.slug ? String(args.slug) : slugify(name)).slice(0, 100);

    return this.db
      .insertInto('spaces')
      .values({
        name,
        slug,
        description: args.description ? String(args.description) : null,
        creatorId: user.id,
        workspaceId: workspace.id,
        visibility: SpaceVisibility.OPEN,
      })
      .returning(['id', 'name', 'slug', 'description', 'visibility', 'createdAt'])
      .executeTakeFirstOrThrow();
  }

  private async updateSpace({ user, workspace, args }: ToolHandlerContext) {
    const space = await this.findSpace(requireString(args, 'spaceId'), workspace.id);
    await this.ensureCanAdminSpace(user, space.id, workspace.id);
    const update: Record<string, any> = { updatedAt: new Date() };
    if (typeof args.name === 'string') {
      update.name = args.name;
    }
    if (typeof args.description === 'string') {
      update.description = args.description;
    }
    return this.db
      .updateTable('spaces')
      .set(update)
      .where('id', '=', space.id)
      .returning(['id', 'name', 'slug', 'description', 'visibility', 'updatedAt'])
      .executeTakeFirstOrThrow();
  }

  private async getComments({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanReadSpace(user, page.spaceId, workspace.id);
    return this.db
      .selectFrom('comments')
      .leftJoin('users as creator', 'creator.id', 'comments.creatorId')
      .select([
        'comments.id',
        'comments.pageId',
        'comments.content',
        'comments.type',
        'comments.selection',
        'comments.resolvedAt',
        'comments.createdAt',
        'comments.updatedAt',
        'creator.id as creatorId',
        'creator.name as creatorName',
        'creator.email as creatorEmail',
      ])
      .where('comments.workspaceId', '=', workspace.id)
      .where('comments.pageId', '=', page.id)
      .where('comments.deletedAt', 'is', null)
      .orderBy('comments.createdAt', 'asc')
      .limit(limit(args.limit))
      .execute();
  }

  private async createComment({ user, workspace, args }: ToolHandlerContext) {
    const page = await this.findPage(requireString(args, 'pageId'), workspace.id);
    await this.ensureCanReadSpace(user, page.spaceId, workspace.id);
    return this.db
      .insertInto('comments')
      .values({
        content: simpleDoc(plainText(args.content ?? '')),
        creatorId: user.id,
        lastEditedById: user.id,
        pageId: page.id,
        spaceId: page.spaceId,
        workspaceId: workspace.id,
        type: 'page',
      })
      .returning(['id', 'pageId', 'content', 'type', 'createdAt'])
      .executeTakeFirstOrThrow();
  }

  private async updateComment({ user, workspace, args }: ToolHandlerContext) {
    const commentId = requireString(args, 'commentId');
    const comment = await this.db
      .selectFrom('comments')
      .select(['id', 'creatorId', 'spaceId'])
      .where('id', '=', commentId)
      .where('workspaceId', '=', workspace.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }
    if (comment.creatorId !== user.id && !isWorkspaceAdmin(user)) {
      throw new ForbiddenException('You can only edit your own comments');
    }
    await this.ensureCanReadSpace(user, comment.spaceId, workspace.id);
    return this.db
      .updateTable('comments')
      .set({
        content: simpleDoc(plainText(args.content ?? '')),
        editedAt: new Date(),
        lastEditedById: user.id,
        updatedAt: new Date(),
      })
      .where('id', '=', comment.id)
      .returning(['id', 'pageId', 'content', 'type', 'editedAt', 'updatedAt'])
      .executeTakeFirstOrThrow();
  }

  private async searchAttachments({ user, workspace, args }: ToolHandlerContext) {
    const query = requireString(args, 'query');
    return this.db
      .selectFrom('attachments')
      .innerJoin('spaces', 'spaces.id', 'attachments.spaceId')
      .select([
        'attachments.id',
        'attachments.fileName',
        'attachments.fileExt',
        'attachments.mimeType',
        'attachments.fileSize',
        'attachments.pageId',
        'attachments.spaceId',
        'attachments.createdAt',
      ])
      .where('attachments.workspaceId', '=', workspace.id)
      .where('attachments.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('attachments.fileName', 'ilike', `%${query}%`),
          eb('attachments.textContent', 'ilike', `%${query}%`),
        ]),
      )
      .where((eb) => this.accessibleSpacePredicate(eb, user))
      .orderBy('attachments.createdAt', 'desc')
      .limit(limit(args.limit))
      .execute();
  }

  private async listWorkspaceMembers({ workspace, args }: ToolHandlerContext) {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    let q = this.db
      .selectFrom('users')
      .select([
        'id',
        'name',
        'email',
        'role',
        'avatarUrl',
        'lastActiveAt',
        'lastLoginAt',
        'createdAt',
      ])
      .where('workspaceId', '=', workspace.id)
      .where('deletedAt', 'is', null);

    if (query) {
      q = q.where((eb) =>
        eb.or([
          eb('name', 'ilike', `%${query}%`),
          eb('email', 'ilike', `%${query}%`),
        ]),
      );
    }

    return q.orderBy('name', 'asc').limit(limit(args.limit)).execute();
  }

  private async getCurrentUser({ user, workspace }: ToolHandlerContext) {
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      workspace: {
        id: workspace.id,
        name: workspace.name,
      },
    };
  }

  private async copyPage(
    user: User,
    workspaceId: string,
    page: any,
    spaceId: string,
    title?: string,
  ) {
    return this.db
      .insertInto('pages')
      .values({
        title: title ? String(title) : `Copy of ${page.title ?? 'Untitled'}`,
        slugId: generateSlugId(),
        parentPageId: null,
        spaceId,
        workspaceId,
        creatorId: user.id,
        lastUpdatedById: user.id,
        content: page.content,
        textContent: page.textContent,
        icon: page.icon,
      })
      .returning(['id', 'title', 'slugId', 'spaceId', 'parentPageId', 'createdAt'])
      .executeTakeFirstOrThrow();
  }

  private async findPage(pageId: string, workspaceId: string) {
    const page = await this.db
      .selectFrom('pages')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where((eb) => eb.or([eb('id', '=', pageId), eb('slugId', '=', pageId)]))
      .executeTakeFirst();
    if (!page) {
      throw new NotFoundException('Page not found');
    }
    return page;
  }

  private async findSpace(spaceId: string, workspaceId: string) {
    const space = await this.db
      .selectFrom('spaces')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where((eb) => eb.or([eb('id', '=', spaceId), eb('slug', '=', spaceId)]))
      .executeTakeFirst();
    if (!space) {
      throw new NotFoundException('Space not found');
    }
    return space;
  }

  private async ensureCanReadSpace(user: User, spaceId: string, workspaceId: string) {
    if (isWorkspaceAdmin(user)) {
      return;
    }
    const row = await this.db
      .selectFrom('spaces')
      .leftJoin('spaceMembers', (join) =>
        join
          .onRef('spaceMembers.spaceId', '=', 'spaces.id')
          .on('spaceMembers.userId', '=', user.id)
          .on('spaceMembers.deletedAt', 'is', null),
      )
      .select(['spaces.id', 'spaces.visibility', 'spaceMembers.role'])
      .where('spaces.id', '=', spaceId)
      .where('spaces.workspaceId', '=', workspaceId)
      .where('spaces.deletedAt', 'is', null)
      .executeTakeFirst();

    if (!row || (row.visibility !== SpaceVisibility.OPEN && !row.role)) {
      throw new ForbiddenException();
    }
  }

  private async ensureCanWriteSpace(user: User, spaceId: string, workspaceId: string) {
    if (isWorkspaceAdmin(user)) {
      return;
    }
    const row = await this.db
      .selectFrom('spaceMembers')
      .select('role')
      .where('spaceId', '=', spaceId)
      .where('userId', '=', user.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    if (![SpaceRole.ADMIN, SpaceRole.WRITER].includes(row?.role as SpaceRole)) {
      throw new ForbiddenException();
    }

    await this.findSpace(spaceId, workspaceId);
  }

  private async ensureCanAdminSpace(user: User, spaceId: string, workspaceId: string) {
    if (isWorkspaceAdmin(user)) {
      return;
    }
    const row = await this.db
      .selectFrom('spaceMembers')
      .select('role')
      .where('spaceId', '=', spaceId)
      .where('userId', '=', user.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    if (row?.role !== SpaceRole.ADMIN) {
      throw new ForbiddenException();
    }

    await this.findSpace(spaceId, workspaceId);
  }

  private ensureWorkspaceAdmin(user: User) {
    if (!isWorkspaceAdmin(user)) {
      throw new ForbiddenException();
    }
  }

  private accessibleSpacePredicate(eb: any, user: User) {
    if (isWorkspaceAdmin(user)) {
      return sql`true`;
    }

    return eb.or([
      eb('spaces.visibility', '=', SpaceVisibility.OPEN),
      eb.exists(
        eb
          .selectFrom('spaceMembers')
          .select('spaceMembers.id')
          .whereRef('spaceMembers.spaceId', '=', 'spaces.id')
          .where('spaceMembers.userId', '=', user.id)
          .where('spaceMembers.deletedAt', 'is', null),
      ),
    ]);
  }
}
