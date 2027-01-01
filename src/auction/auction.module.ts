import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AuctionController } from 'src/auction/auction.controller'
import { AuctionFinalizerService } from 'src/auction/auction-finalizer.service'
import { AuctionEventsService } from 'src/auction/auction-events.service'
import { AuctionService } from 'src/auction/auction.service'
import { Auction } from 'src/auction/entities/auction.entity'
import { AuthModule } from 'src/auth/auth.module'

@Module({
  imports: [TypeOrmModule.forFeature([Auction]), AuthModule],
  controllers: [AuctionController],
  providers: [AuctionService, AuctionFinalizerService, AuctionEventsService],
  exports: [TypeOrmModule, AuctionEventsService]
})
export class AuctionModule {}
