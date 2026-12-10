import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard } from '../../common/permissions.guard';
import { SuperadminGuard } from '../../common/superadmin.guard';
import { SeriesController } from './series.controller';
import { SeriesService } from './series.service';

/**
 * Application-number series given to brokers (2026-12-10). `EmailService` comes
 * from its `@Global()` module; the guards and `JwtModule` are provided here, as
 * every module does — a guard whose dependency is missing fails at BOOT.
 */
@Module({
  imports: [JwtModule.register({})],
  controllers: [SeriesController],
  providers: [SeriesService, PrismaService, JwtAuthGuard, PermissionsGuard, SuperadminGuard],
})
export class SeriesModule {}
