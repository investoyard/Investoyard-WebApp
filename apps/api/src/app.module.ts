import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaService } from './prisma/prisma.service';
import { TenantMiddleware } from './common/tenant.middleware';
import { AuditInterceptor } from './common/audit.interceptor';
import { RedisModule } from './common/redis.service';
import { ProviderConfigModule } from './common/provider-config.service';
import { TemplateModule } from './common/template.service';
import { MessagingModule } from './common/messaging.service';
import { EmailModule } from './common/email.service';
import { MessageLogModule } from './common/message-log.service';
import { HealthModule } from './modules/health/health.module';
import { UploadModule } from './modules/upload/upload.module';
import { AuthModule } from './modules/auth/auth.module';
import { ProfilesModule } from './modules/profiles/profiles.module';
import { IpoModule } from './modules/ipo/ipo.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { SettingsModule } from './modules/settings/settings.module';
import { AdminModule } from './modules/admin/admin.module';
import { ApplicationsModule } from './modules/applications/applications.module';
import { RailModule } from './modules/rail/rail.module';
import { ConsentModule } from './modules/consent/consent.module';
import { WatchlistModule } from './modules/watchlist/watchlist.module';
import { DevicesModule } from './modules/devices/devices.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module';
import { SubscriptionModule } from './modules/subscription/subscription.module';
import { MetricsModule } from './modules/metrics/metrics.module';
import { IpoPipelineModule } from './modules/ipo-pipeline/ipo-pipeline.module';
import { SeriesModule } from './modules/series/series.module';
import { CampaignModule } from './modules/campaign/campaign.module';
import { MastersModule } from './modules/masters/masters.module';
import { BiddingModule } from './modules/bidding/bidding.module';
import { PartnerModule } from './modules/partner/partner.module';
import { BannersModule } from './modules/banners/banners.module';
import { PostsModule } from './modules/posts/posts.module';
import { AllotmentModule } from './modules/allotment/allotment.module';
import { IpoImportModule } from './modules/ipo-import/ipo-import.module';
import { GmpEntryModule } from './modules/gmp-entry/gmp-entry.module';
import { GmpFeedModule } from './modules/gmp-feed/gmp-feed.module';
import { PartnerOnboardingModule } from './modules/partner-onboarding/partner-onboarding.module';
import { MessageLogApiModule } from './modules/message-log/message-log.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    RedisModule,
    ProviderConfigModule,
    TemplateModule,
    MessagingModule,
    EmailModule,
    AlertsModule,
    MessageLogModule,
    HealthModule,
    UploadModule,
    AuthModule,
    ProfilesModule,
    IpoModule,
    TenantsModule,
    SettingsModule,
    AdminModule,
    ApplicationsModule,
    RailModule,
    ConsentModule,
    WatchlistModule,
    DevicesModule,
    NotificationsModule,
    WhatsappModule,
    SubscriptionModule,
    MetricsModule,
    IpoPipelineModule,
    SeriesModule,
    CampaignModule,
    DashboardModule,
    MastersModule,
    BiddingModule,
    PartnerModule,
    BannersModule,
    PostsModule,
    AllotmentModule,
    IpoImportModule,
    GmpEntryModule,
    GmpFeedModule,
    PartnerOnboardingModule,
    MessageLogApiModule,
  ],
  providers: [
    PrismaService,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule implements NestModule {
  /** Establish the tenant context on every request before guards/controllers run. */
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
