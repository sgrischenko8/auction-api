import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator'
import { MAX_AMOUNT } from 'src/common/constants'

export class PlaceBidDto {
  /** Сума ставки, у копійках */
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount: number

  /** Брати участь анонімно (за окрему плату, одноразово на лот) */
  @IsOptional()
  @IsBoolean()
  anonymous?: boolean
}
