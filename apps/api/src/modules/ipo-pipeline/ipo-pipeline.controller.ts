import { Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { IpoPipelineService, type RunKind } from './ipo-pipeline.service';

export class PipelineUpdateDto {
  @IsString() id!: string;
  /** link to a catalogue IPO by symbol; '' or null unlinks */
  @IsOptional() @IsString() ipoSymbol?: string | null;
  @IsOptional() @IsBoolean() hidden?: boolean;
  @IsOptional() @IsIn(['mainboard', 'sme']) board?: string;
  @IsOptional() @IsString() note?: string | null;
  @IsOptional() @IsBoolean() clearReview?: boolean;
}

/** Attach the pipeline's newest DRHP / RHP / prospectus to the linked IPO; `types` narrows it. */
export class PipelineAttachDto {
  @IsString() id!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsIn(['DRHP', 'RHP', 'Prospectus'], { each: true }) types?: string[];
}

export class PipelineAttachAllDto {
  /** true: count what would be attached, write nothing */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class PipelineRunDto {
  @IsIn(['lists', 'status', 'backfill', 'sme', 'yearly']) kind!: RunKind;
}

/** GET /ipo-pipeline — public: companies in SEBI's (mainboard) and NSE Emerge's (SME) draft-offer process, with the regulator's own links. */
@Controller('ipo-pipeline')
export class IpoPipelineController {
  constructor(private readonly svc: IpoPipelineService) {}

  @Get()
  list() {
    return this.svc.publicList();
  }

  @Get('summary')
  summary() {
    return this.svc.publicSummary();
  }
}

/**
 * Admin → IPO Management → IPO Pipeline. Reading needs `ipos.view`, changing a
 * record or starting a fetch `ipos.manage` — the people who enter IPO data.
 * Every reference travels in the query or the body, never the path.
 */
@Controller('admin/ipo-pipeline')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class IpoPipelineAdminController {
  constructor(private readonly svc: IpoPipelineService) {}

  @Get()
  @RequirePermissions('ipos.view')
  list(@Query() q: any) {
    return this.svc.adminList({ status: q.status, q: q.q, review: q.review, hidden: q.hidden, board: q.board, year: q.year, page: q.page, per: q.per });
  }

  @Get('detail')
  @RequirePermissions('ipos.view')
  detail(@Query('id') id: string) {
    return this.svc.adminDetail(id);
  }

  @Patch('update')
  @RequirePermissions('ipos.manage')
  update(@Req() req: any, @Body() dto: PipelineUpdateDto) {
    return this.svc.adminUpdate(req.user?.sub, dto);
  }

  @Post('attach')
  @RequirePermissions('ipos.manage')
  attach(@Req() req: any, @Body() dto: PipelineAttachDto) {
    return this.svc.attachDocuments(req.user?.sub, dto);
  }

  @Post('attach-all')
  @RequirePermissions('ipos.manage')
  attachAll(@Req() req: any, @Body() dto: PipelineAttachAllDto) {
    return this.svc.attachAll(req.user?.sub, dto.dryRun !== false);
  }

  @Post('run')
  @RequirePermissions('ipos.manage')
  run(@Body() dto: PipelineRunDto) {
    return this.svc.start(dto.kind);
  }
}
