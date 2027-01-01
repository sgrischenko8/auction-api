import { IsEnum, IsOptional } from 'class-validator'
import { AuctionStatus } from 'src/auction/enums/auction-status.enum'
import { TakeAndSkipDto } from 'src/common/dto/take-and-skip.dto'

export class ListAuctionsDto extends TakeAndSkipDto {
  @IsOptional()
  @IsEnum(AuctionStatus)
  status?: AuctionStatus
}
