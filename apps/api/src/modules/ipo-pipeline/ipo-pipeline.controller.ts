import { Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { IpoPipelineService } from './ipo-pipeline.service';

export class PipelineUpdateDto {
  @IsString() id!: string;
  /** link to a catalogue IPO by symbol; '' or null unlinks */
  @IsOptional() @IsString() ipoSymbol?: string | null;
  @IsOptional() @IsBoolean() hidden?: boolean;
  @IsOptional() @IsIn(['mainboard', 'sme']) board?: string;
  @IsOptional() @IsString() note?: string | null;
  @IsOptional() @IsBoolean() clearReview?: boolean;
}

export class PipelineRunDto {
  @IsIn(['lists', 'status', 'backfill']) kind!: 'lists' | 'status' | 'backfill';
}

/** GET /ipo-pipeline — public: the companies in SEBI's draft-offer process, with SEBI's own links. */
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
    return this.svc.adminList({ status: q.status, q: q.q, review: q.review, hidden: q.hidden });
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

  @Post('run')
  @RequirePermissions('ipos.manage')
  run(@Body() dto: PipelineRunDto) {
    return this.svc.start(dto.kind);
  }
}
