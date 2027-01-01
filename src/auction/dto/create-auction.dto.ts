import { Type } from 'class-transformer'
import { IsDate, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator'
import { MAX_AMOUNT } from 'src/common/constants'

export class CreateAuctionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string

  /** Стартова ціна, у копійках */
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  startingPrice: number

  /** Мінімальний крок підвищення, у копійках (за замовчуванням 100) */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  minStep?: number

  /** Час завершення (ISO 8601), має бути в майбутньому */
  @Type(() => Date)
  @IsDate()
  endsAt: Date
}
