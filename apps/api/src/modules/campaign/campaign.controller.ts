import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { SuperadminGuard } from '../../common/superadmin.guard';
import { CampaignService } from './campaign.service';
import { CampaignBuildService } from './campaign-build.service';

export class CampaignPlanUpdateDto {
  @IsString() @MaxLength(40) key!: string;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  /** checked in full by campaignSettingsProblems() in the service */
  @IsObject() settings!: Record<string, unknown>;
}

export class CampaignTemplateSaveDto {
  @IsString() @MaxLength(60) baseId!: string;
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  /** brand / ghost texts, or the shared lines; checked in the service */
  @IsObject() content!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class CampaignTemplateApproveDto {
  @IsString() @MaxLength(60) id!: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) checklist!: string[];
  @IsOptional() @IsBoolean() nativeChecked?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class CampaignTemplateRejectDto {
  @IsString() @MaxLength(60) id!: string;
  @IsString() @MaxLength(2000) note!: string;
}

export class CampaignSaveDto {
  @IsString() @MaxLength(60) ipoId!: string;
  @IsBoolean() enabled!: boolean;
  @IsString() @MaxLength(40) planKey!: string;
  /** settings that differ from the plan; checked in full by the service */
  @IsOptional() @IsObject() overrides?: Record<string, unknown> | null;
  @IsOptional() @IsObject() content?: Record<string, unknown>;
}

/**
 * IPO Campaign Module (2026-12-11). Investoyard's own team only: every route
 * needs scope "all" (SuperadminGuard) plus its campaign permission, so a
 * partner role can never reach it whatever it is given.
 *   campaign.view       read
 *   campaign.prepare    set up an IPO's campaign, rebuild its posts
 *   campaign.templates  edit plans and templates
 */
@Controller('admin/campaigns')
@UseGuards(JwtAuthGuard, PermissionsGuard, SuperadminGuard)
export class CampaignController {
  constructor(private readonly svc: CampaignService, private readonly build: CampaignBuildService) {}

  @Get()
  @RequirePermissions('campaign.view')
  list() { return this.build.list(); }

  @Get('ipo')
  @RequirePermissions('campaign.view')
  ipo(@Query('symbol') symbol: string) { return this.build.detail(String(symbol ?? '').trim().toUpperCase()); }

  @Post('save')
  @RequirePermissions('campaign.prepare')
  save(@Req() req: any, @Body() dto: CampaignSaveDto) { return this.build.save(req.user?.sub, dto as any); }

  @Post('rebuild')
  @RequirePermissions('campaign.prepare')
  async rebuild(@Req() req: any, @Body() dto: { campaignId?: string }) {
    const id = String(dto?.campaignId ?? '');
    return this.build.rebuild(id, req.user?.sub ?? null, await this.build.nameOf(req.user?.sub));
  }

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

  @Post('templates/save')
  @RequirePermissions('campaign.templates')
  saveTemplate(@Req() req: any, @Body() dto: CampaignTemplateSaveDto) { return this.svc.saveTemplate(req.user?.sub, dto); }

  @Post('templates/approve')
  @RequirePermissions('campaign.templates')
  approveTemplate(@Req() req: any, @Body() dto: CampaignTemplateApproveDto) { return this.svc.approveTemplate(req.user?.sub, dto); }

  @Post('templates/reject')
  @RequirePermissions('campaign.templates')
  rejectTemplate(@Req() req: any, @Body() dto: CampaignTemplateRejectDto) { return this.svc.rejectTemplate(req.user?.sub, dto); }
}
