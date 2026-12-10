import { Body, Controller, Get, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { SERIES_KINDS } from '@investoyard/shared-types';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { SuperadminGuard } from '../../common/superadmin.guard';
import { SeriesService, SERIES_MAX_COUNT } from './series.service';

export class SeriesBrokerDto {
  @IsString() @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(200) contactPerson?: string;
  @IsOptional() @IsString() @MaxLength(40) mobile?: string;
  @IsString() @MaxLength(1000) emails!: string;
  @IsOptional() @IsString() @MaxLength(1000) defaultCc?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class SeriesBrokerUpdateDto {
  @IsString() id!: string;
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(200) contactPerson?: string;
  @IsOptional() @IsString() @MaxLength(40) mobile?: string;
  @IsOptional() @IsString() @MaxLength(1000) emails?: string;
  @IsOptional() @IsString() @MaxLength(1000) defaultCc?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class SeriesStockDto {
  @IsString() ipoId!: string;
  @IsString() @MaxLength(300) member!: string;
  @IsIn(SERIES_KINDS as unknown as string[]) kind!: string;
  @IsString() @MaxLength(20) from!: string;
  @IsString() @MaxLength(20) to!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Masters -> Printers; optional */
  @IsOptional() @IsString() @MaxLength(60) printerId?: string;
}

/** Change a block's printer (blank = none) or note. The numbers never change. */
export class SeriesStockUpdateDto {
  @IsString() id!: string;
  @IsOptional() @IsString() @MaxLength(60) printerId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class SeriesIdDto {
  @IsString() id!: string;
}

/** One line of an allocation: a series (member + form type) and how many numbers. */
export class SeriesAllocateLineDto {
  @IsString() @MaxLength(300) member!: string;
  @IsIn(SERIES_KINDS as unknown as string[]) kind!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(SERIES_MAX_COUNT) count!: number;
}

export class SeriesAllocateDto {
  @IsString() ipoId!: string;
  /** exactly one of these: a broker from the list, or a partner / branch */
  @IsOptional() @IsString() brokerId?: string;
  @IsOptional() @IsString() tenantId?: string;
  /** one line per form type (each type once); all go in ONE email */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(SERIES_KINDS.length) @ValidateNested({ each: true }) @Type(() => SeriesAllocateLineDto)
  lines!: SeriesAllocateLineDto[];
  /** blank = the standard subject */
  @IsOptional() @IsString() @MaxLength(250) subject?: string;
  @IsOptional() @IsString() @MaxLength(1000) to?: string;
  @IsOptional() @IsString() @MaxLength(1000) cc?: string;
  @IsOptional() @IsString() @MaxLength(300) replyTo?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  /** false: give the block without emailing (it can be sent later with Resend) */
  @IsOptional() @IsBoolean() send?: boolean;
}

export class SeriesResendDto {
  @IsString() id!: string;
  @IsOptional() @IsString() @MaxLength(1000) to?: string;
  @IsOptional() @IsString() @MaxLength(1000) cc?: string;
  @IsOptional() @IsString() @MaxLength(300) replyTo?: string;
}

export class SeriesCancelDto {
  @IsString() id!: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  /** true: the numbers go back to the free pool and can be given again */
  @IsOptional() @IsBoolean() returnToPool?: boolean;
}

/**
 * Application-number series for brokers (2026-12-10). Platform data: our own
 * team only, so every route needs `series.manage` AND scope "all" — a partner
 * role can never hold that scope.
 */
@Controller('admin/series')
@UseGuards(JwtAuthGuard, PermissionsGuard, SuperadminGuard)
@RequirePermissions('series.manage')
export class SeriesController {
  constructor(private readonly svc: SeriesService) {}

  @Get('brokers')
  brokers() { return this.svc.listBrokers(); }

  @Post('brokers')
  createBroker(@Req() req: any, @Body() dto: SeriesBrokerDto) { return this.svc.createBroker(req.user?.sub, dto); }

  @Post('brokers/update')
  updateBroker(@Req() req: any, @Body() dto: SeriesBrokerUpdateDto) {
    const { id, ...rest } = dto;
    return this.svc.updateBroker(req.user?.sub, id, rest);
  }

  @Get('partners')
  partners() { return this.svc.listPartners(); }

  @Get('ipos')
  ipos(@Query('q') q?: string) { return this.svc.ipoOptions(q); }

  @Get('ipo')
  ipo(@Query('id') id: string) { return this.svc.ipoDetail(String(id ?? '')); }

  @Post('stock')
  addStock(@Req() req: any, @Body() dto: SeriesStockDto) { return this.svc.addStock(req.user?.sub, dto); }

  @Post('stock/update')
  updateStock(@Req() req: any, @Body() dto: SeriesStockUpdateDto) {
    const { id, printerId, note } = dto;
    return this.svc.updateStock(req.user?.sub, id, { printerId: printerId === undefined ? undefined : printerId || null, note });
  }

  @Post('stock/delete')
  deleteStock(@Req() req: any, @Body() dto: SeriesIdDto) { return this.svc.deleteStock(req.user?.sub, dto.id); }

  @Post('preview')
  preview(@Body() dto: SeriesAllocateDto) { return this.svc.preview(dto); }

  @Post('allocate')
  allocate(@Req() req: any, @Body() dto: SeriesAllocateDto) { return this.svc.allocate(req.user?.sub, dto); }

  @Post('resend')
  resend(@Req() req: any, @Body() dto: SeriesResendDto) {
    const { id, ...rest } = dto;
    return this.svc.resend(req.user?.sub, id, rest);
  }

  @Post('cancel')
  cancel(@Req() req: any, @Body() dto: SeriesCancelDto) {
    const { id, ...rest } = dto;
    return this.svc.cancel(req.user?.sub, id, rest);
  }

  @Get('allocations')
  allocations(@Query('ipoId') ipoId?: string, @Query('brokerId') brokerId?: string, @Query('tenantId') tenantId?: string) {
    return this.svc.allocations({ ipoId: ipoId || undefined, brokerId: brokerId || undefined, tenantId: tenantId || undefined });
  }

  @Get('allocations.csv')
  async allocationsCsv(@Res() res: any, @Query('ipoId') ipoId?: string, @Query('brokerId') brokerId?: string, @Query('tenantId') tenantId?: string) {
    const csv = await this.svc.allocationsCsv({ ipoId: ipoId || undefined, brokerId: brokerId || undefined, tenantId: tenantId || undefined });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="series-allocations.csv"');
    res.send(csv);
  }

  @Get('usage')
  usage(@Query('ipoId') ipoId: string) { return this.svc.usage(String(ipoId ?? '')); }
}
