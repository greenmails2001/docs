import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { PageAttributeService } from './page-attribute.service';
import {
  CreatePageAttributeDto,
  UpdatePageAttributeDto,
  DeletePageAttributeDto,
  ListPageAttributesDto,
  SearchPageAttributesDto,
  RelationGraphDto,
} from './dto/page-attribute.dto';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User, Workspace } from '@docmost/db/types/entity.types';

@UseGuards(JwtAuthGuard)
@Controller('pages/attributes')
export class PageAttributeController {
  constructor(
    private readonly pageAttributeService: PageAttributeService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('list')
  async list(
    @Body() dto: ListPageAttributesDto,
    @AuthUser() user: User,
  ) {
    const includeInherited = dto.includeInherited !== false;
    return this.pageAttributeService.listForPage(
      dto.pageId,
      includeInherited,
      user,
    );
  }

  @HttpCode(HttpStatus.OK)
  @Post('create')
  async create(
    @Body() dto: CreatePageAttributeDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.pageAttributeService.create(dto, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('update')
  async update(
    @Body() dto: UpdatePageAttributeDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.pageAttributeService.update(dto, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('delete')
  async delete(
    @Body() dto: DeletePageAttributeDto,
    @AuthUser() user: User,
  ) {
    await this.pageAttributeService.delete(dto.attributeId, user);
    return { success: true };
  }

  @HttpCode(HttpStatus.OK)
  @Post('search')
  async search(
    @Body() dto: SearchPageAttributesDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.pageAttributeService.searchPages(dto, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('relation-graph')
  async relationGraph(
    @Body() dto: RelationGraphDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.pageAttributeService.getRelationGraph(
      dto.pageId,
      user,
      workspace.id,
      dto.maxDepth ?? 3,
      dto.includeBacklinks ?? true,
    );
  }
}
