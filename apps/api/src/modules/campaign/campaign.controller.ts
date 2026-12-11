import { BadRequestException, Body, Controller, Get, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { extname } from 'path';
import { UPLOAD_DIR } from '../upload/upload.module';
import { ArrayMaxSize, IsArray, IsBoolean, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { SuperadminGuard } from '../../common/superadmin.guard';
import { CampaignService } from './campaign.service';
import { CampaignBuildService } from './campaign-build.service';
import { CampaignLiveService } from './campaign-live.service';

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

export class CampaignPostEditDto {
  @IsString() @MaxLength(60) postId!: string;
  @IsString() @MaxLength(5000) text!: string;
}

export class CampaignPostRefDto {
  @IsString() @MaxLength(60) postId!: string;
}

export class CampaignPostIdsDto {
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) postIds!: string[];
}

export class CampaignPostDecideDto {
  @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) postIds!: string[];
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

/**
 * IPO Campaign Module (2026-12-11). Investoyard's own team only: every route
 * needs scope "all" (SuperadminGuard) plus its campaign permission, so a
 * partner role can never reach it whatever it is given.
 *   campaign.view       read
 *   campaign.prepare    set up an IPO's campaign, rebuild its posts
 *   campaign.templates  edit plans and templates
 *   campaign.approve    approve or reject posts a colleague edited
 */
@Controller('admin/campaigns')
@UseGuards(JwtAuthGuard, PermissionsGuard, SuperadminGuard)
export class CampaignController {
  constructor(private readonly svc: CampaignService, private readonly build: CampaignBuildService, private readonly live: CampaignLiveService) {}

  @Get()
  @RequirePermissions('campaign.view')
  list() { return this.build.list(); }

  @Get('ipo')
  @RequirePermissions('campaign.view')
  ipo(@Query('symbol') symbol: string) { return this.build.detail(String(symbol ?? '').trim().toUpperCase()); }

  @Post('save')
  @RequirePermissions('campaign.prepare')
  save(@Req() req: any, @Body() dto: CampaignSaveDto) { return this.build.save(req.user?.sub, dto as any); }

  /**
   * A post image, drawn in the browser or uploaded by staff, multipart 'file'
   * plus campaignId, postIds (comma-separated), source and spec. PNG, JPG or
   * WEBP only — never SVG, which can carry script — up to 4 MB.
   */
  @Post('images')
  @RequirePermissions('campaign.prepare')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: UPLOAD_DIR,
      filename: (_req: any, file: any, cb: any) => cb(null, `campaign-${randomUUID()}${extname(file.originalname).toLowerCase() || '.png'}`),
    }),
    limits: { fileSize: 4 * 1024 * 1024 },
    fileFilter: (_req: any, file: any, cb: any) => ['.png', '.jpg', '.jpeg', '.webp'].includes(extname(file.originalname).toLowerCase())
      ? cb(null, true) : cb(new BadRequestException('Only PNG, JPG or WEBP images are allowed.'), false),
  }))
  images(@Req() req: any, @UploadedFile() file: any, @Body() body: any) {
    if (!file) throw new BadRequestException('No image received.');
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const base = process.env.UPLOADS_BASE_URL || `${proto}://${host}`;
    const source = body?.source === 'uploaded' ? 'uploaded' : 'generated';
    return this.build.setImage(req.user?.sub, {
      campaignId: String(body?.campaignId ?? ''), postIds: String(body?.postIds ?? '').split(',').map((x) => x.trim()).filter(Boolean),
      url: `${base}/api/uploads/${file.filename}`, source, spec: body?.spec ? String(body.spec).slice(0, 80) : undefined,
    });
  }

  @Post('images/revert')
  @RequirePermissions('campaign.prepare')
  revertImage(@Req() req: any, @Body() body: { campaignId?: string; postIds?: string[] }) {
    return this.build.revertImage(req.user?.sub, { campaignId: String(body?.campaignId ?? ''), postIds: Array.isArray(body?.postIds) ? body!.postIds!.map(String) : [] });
  }

  @Post('posts/edit')
  @RequirePermissions('campaign.prepare')
  editPost(@Req() req: any, @Body() dto: CampaignPostEditDto) { return this.build.editPost(req.user?.sub, dto); }

  @Post('posts/undo-edit')
  @RequirePermissions('campaign.prepare')
  undoEdit(@Req() req: any, @Body() dto: CampaignPostRefDto) { return this.build.undoEdit(req.user?.sub, dto); }

  @Post('posts/approve')
  @RequirePermissions('campaign.approve')
  approvePosts(@Req() req: any, @Body() dto: CampaignPostDecideDto) { return this.build.decidePosts(req.user?.sub, { ...dto, decision: 'approved' }); }

  @Post('posts/reject')
  @RequirePermissions('campaign.approve')
  rejectPosts(@Req() req: any, @Body() dto: CampaignPostDecideDto) { return this.build.decidePosts(req.user?.sub, { ...dto, decision: 'rejected' }); }

  @Get('due')
  @RequirePermissions('campaign.view')
  due() { return this.live.dueList(); }

  @Get('summary')
  @RequirePermissions('campaign.view')
  summary() { return this.live.summary(); }

  @Post('posts/mark-posted')
  @RequirePermissions('campaign.prepare')
  markPosted(@Req() req: any, @Body() dto: CampaignPostIdsDto) { return this.live.markPosted(req.user?.sub, dto.postIds); }

  @Post('posts/unmark-posted')
  @RequirePermissions('campaign.prepare')
  unmarkPosted(@Req() req: any, @Body() dto: CampaignPostIdsDto) { return this.live.unmarkPosted(req.user?.sub, dto.postIds); }

  @Post('posts/release')
  @RequirePermissions('campaign.approve')
  release(@Req() req: any, @Body() dto: CampaignPostDecideDto) { return this.live.release(req.user?.sub, dto.postIds, dto.note); }

  @Post('posts/refresh-figures')
  @RequirePermissions('campaign.prepare')
  refreshFigures(@Req() req: any, @Body() dto: CampaignPostIdsDto) { return this.live.refreshFigures(req.user?.sub, dto.postIds); }

  @Get('approvals')
  @RequirePermissions('campaign.view')
  approvals() { return this.build.approvals(); }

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
