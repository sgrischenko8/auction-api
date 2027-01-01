import { Module } from '@nestjs/common'
import { AuctionModule } from 'src/auction/auction.module'
import { AuthModule } from 'src/auth/auth.module'
import { HandoverController } from 'src/handover/handover.controller'
import { HandoverService } from 'src/handover/handover.service'

@Module({
  imports: [AuthModule, AuctionModule],
  controllers: [HandoverController],
  providers: [HandoverService]
})
export class HandoverModule {}
