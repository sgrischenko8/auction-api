import { Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'
import configuration from 'src/config/configuration'
import type { DbConfig } from 'src/config/configuration'
import { AuctionModule } from 'src/auction/auction.module'
import { UserModule } from 'src/user/user.module'
import { AuthModule } from 'src/auth/auth.module'
import { BidModule } from 'src/bid/bid.module'
import { HandoverModule } from 'src/handover/handover.module'
import { HealthModule } from 'src/health/health.module'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        ...config.getOrThrow<DbConfig>('db'),
        autoLoadEntities: true,
        synchronize: false,
        migrations: config.getOrThrow<boolean>('runMigrations') ? [__dirname + '/migrations/*{.ts,.js}'] : [],
        migrationsRun: config.getOrThrow<boolean>('runMigrations')
      })
    }),
    HealthModule,
    UserModule,
    AuctionModule,
    BidModule,
    AuthModule,
    HandoverModule
  ]
})
export class AppModule {}
