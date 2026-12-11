import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { SuperadminGuard } from '../../common/superadmin.guard';
import { CampaignService } from './campaign.service';

export class CampaignPlanUpdateDto {
  @IsString() @MaxLength(40) key!: string;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  /** checked in full by campaignSettingsProblems() in the service */
  @IsObject() settings!: Record<string, unknown>;
}

/**
 * IPO Campaign Module (2026-12-11). Investoyard's own team only: every route
 * needs scope "all" (SuperadminGuard) plus its campaign permission, so a
 * partner role can never reach it whatever it is given.
 *   campaign.view       read
 *   campaign.templates  edit plans and templates
 */
@Controller('admin/campaigns')
@UseGuards(JwtAuthGuard, PermissionsGuard, SuperadminGuard)
export class CampaignController {
  constructor(private readonly svc: CampaignService) {}

  @Get('plans')
  @RequirePermissions('campaign.view')
  plans() { return this.svc.listPlans(); }

  @Post('plans/update')
  @RequirePermissions('campaign.templates')
  updatePlan(@Req() req: any, @Body() dto: CampaignPlanUpdateDto) { return this.svc.updatePlan(req.user?.sub, dto); }

  @Get('templates')
  @RequirePermissions('campaign.view')
  templates() { return this.svc.listTemplates(); }

  @Get('templates/detail')
  @RequirePermissions('campaign.view')
  template(@Query('id') id: string) { return this.svc.templateDetail(String(id ?? '')); }

  @Post('templates/import')
  @RequirePermissions('campaign.templates')
  importStarter(@Req() req: any) { return this.svc.importStarter(req.user?.sub); }
}
