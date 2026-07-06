import { Module } from '@nestjs/common';
import { PageCloneController } from './page-clone.controller';
import { PageCloneService } from './page-clone.service';
import { PageAccessModule } from '../page/page-access/page-access.module';

@Module({
  imports: [PageAccessModule],
  controllers: [PageCloneController],
  providers: [PageCloneService],
  exports: [PageCloneService],
})
export class PageCloneModule {}
