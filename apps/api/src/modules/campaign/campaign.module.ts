import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { SuperadminGuard } from '../../common/superadmin.guard';
import { CampaignController } from './campaign.controller';
import { CampaignService } from './campaign.service';
import { CampaignBuildService } from './campaign-build.service';
import { CampaignLiveService } from './campaign-live.service';

/** IPO Campaign Module (2026-12-11). Guards and JwtModule are provided here, as
 *  every module does: a guard whose dependency is missing fails at BOOT. */
@Module({
  imports: [JwtModule.register({})],
  controllers: [CampaignController],
  providers: [CampaignService, CampaignBuildService, CampaignLiveService, PrismaService, JwtAuthGuard, PermissionsGuard, SuperadminGuard],
})
export class CampaignModule {}
