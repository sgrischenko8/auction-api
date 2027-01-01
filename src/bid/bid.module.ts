import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AuctionModule } from 'src/auction/auction.module'
import { Auction } from 'src/auction/entities/auction.entity'
import { AuthModule } from 'src/auth/auth.module'
import { BidController } from 'src/bid/bid.controller'
import { BidService } from 'src/bid/bid.service'
import { Bid } from 'src/bid/entities/bid.entity'
import { User } from 'src/user/entities/user.entity'

@Module({
  imports: [TypeOrmModule.forFeature([Bid, Auction, User]), AuthModule, AuctionModule],
  controllers: [BidController],
  providers: [BidService],
  exports: [TypeOrmModule]
})
export class BidModule {}
