import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { PageCloneService } from './page-clone.service';
import {
  ClonePageDto,
  UnclonePageDto,
  ListLocationsDto,
} from './dto/page-clone.dto';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User, Workspace } from '@docmost/db/types/entity.types';

@UseGuards(JwtAuthGuard)
@Controller('pages/clone')
export class PageCloneController {
  constructor(
    private readonly pageCloneService: PageCloneService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post()
  async clone(
    @Body() dto: ClonePageDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.pageCloneService.clonePage(dto, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('unclone')
  async unclone(
    @Body() dto: UnclonePageDto,
    @AuthUser() user: User,
  ) {
    return this.pageCloneService.unclonePage(dto, user);
  }

  @HttpCode(HttpStatus.OK)
  @Post('locations')
  async locations(
    @Body() dto: ListLocationsDto,
    @AuthUser() user: User,
  ) {
    return this.pageCloneService.listLocations(dto.pageId, user);
  }

  @HttpCode(HttpStatus.OK)
  @Post('delete-impact')
  async deleteImpact(
    @Body() dto: UnclonePageDto,
    @AuthUser() user: User,
  ) {
    return this.pageCloneService.getDeleteImpact(dto.cloneId, user);
  }
}
