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
  @IsIn(['lists', 'status', 'backfill', 'sme', 'yearly', 'details']) kind!: RunKind;
}

/** Read this company's newest offer document now (2026-12-09). */
export class PipelineReadDto {
  @IsString() id!: string;
}

/** Create the IPO hidden, prefilled from the DRHP, and link it (2026-12-09). */
export class PipelineAddToCatalogueDto {
  @IsString() id!: string;
  @IsString() symbol!: string;
  @IsOptional() @IsString() name?: string;
}

/** Set the company's logo: an uploaded file, remove it, or search the website again. */
export class PipelineLogoDto {
  @IsString() id!: string;
  @IsIn(['upload', 'remove', 'auto']) action!: 'upload' | 'remove' | 'auto';
  @IsOptional() @IsString() logoUrl?: string;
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

  /** The fetch log, paged: ?day=today|yesterday|7d|30d|YYYY-MM-DD &kind= &failed=1 &page= &per= */
  @Get('runs')
  @RequirePermissions('ipos.view')
  runs(@Query() q: any) {
    return this.svc.runLog({ day: q.day, kind: q.kind, failed: q.failed, page: q.page, per: q.per });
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

  @Post('read')
  @RequirePermissions('ipos.manage')
  read(@Req() req: any, @Body() dto: PipelineReadDto) {
    return this.svc.readDetailsNow(req.user?.sub, dto.id);
  }

  @Post('logo')
  @RequirePermissions('ipos.manage')
  logo(@Req() req: any, @Body() dto: PipelineLogoDto) {
    return this.svc.setLogo(req.user?.sub, dto);
  }

  @Post('add-to-catalogue')
  @RequirePermissions('ipos.manage')
  addToCatalogue(@Req() req: any, @Body() dto: PipelineAddToCatalogueDto) {
    return this.svc.addToCatalogue(req.user?.sub, dto);
  }

  /** Copy what the read RHP states into the linked IPO — only into fields it has empty. */
  @Post('fill-ipo')
  @RequirePermissions('ipos.manage')
  fillIpo(@Req() req: any, @Body() dto: PipelineReadDto) {
    return this.svc.fillIpo(req.user?.sub, dto.id);
  }

  @Post('run')
  @RequirePermissions('ipos.manage')
  run(@Body() dto: PipelineRunDto) {
    return this.svc.start(dto.kind);
  }
}
