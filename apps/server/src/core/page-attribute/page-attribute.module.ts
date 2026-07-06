import { Module } from '@nestjs/common';
import { PageAttributeController } from './page-attribute.controller';
import { PageAttributeService } from './page-attribute.service';
import { PageAccessModule } from '../page/page-access/page-access.module';

@Module({
  imports: [PageAccessModule],
  controllers: [PageAttributeController],
  providers: [PageAttributeService],
  exports: [PageAttributeService],
})
export class PageAttributeModule {}
