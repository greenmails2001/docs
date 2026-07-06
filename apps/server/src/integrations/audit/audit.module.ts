import { Global, Module } from '@nestjs/common';
import { AUDIT_SERVICE, HbcAuditService, NoopAuditService } from './audit.service';
import { AuditController } from './audit.controller';

@Global()
@Module({
  controllers: [AuditController],
  providers: [
    HbcAuditService,
    {
      provide: AUDIT_SERVICE,
      useExisting: HbcAuditService,
    },
    NoopAuditService,
  ],
  exports: [AUDIT_SERVICE],
})
export class HbcAuditModule {}
