import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { IpoPipelineAdminController, IpoPipelineController } from './ipo-pipeline.controller';
import { IpoPipelineService } from './ipo-pipeline.service';
import { PipelineDetailsService } from './pipeline-details.service';

/**
 * The IPO pipeline (2026-12-07): SEBI's DRHP/RHP filings and draft-offer
 * processing status. `AlertsService` comes from its `@Global()` module; the
 * guards and `JwtModule` are provided here, as every module does — a guard whose
 * dependency is missing fails at BOOT and takes every route down with it.
 */
@Module({
  imports: [JwtModule.register({})],
  controllers: [IpoPipelineController, IpoPipelineAdminController],
  providers: [IpoPipelineService, PipelineDetailsService, PrismaService, JwtAuthGuard, PermissionsGuard],
})
export class IpoPipelineModule {}
