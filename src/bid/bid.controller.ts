import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { AuthGuard, AuthUser, OptionalAuthGuard } from 'src/auth/auth.guard'
import { CurrentUser } from 'src/auth/current-user.decorator'
import { PlaceBidDto } from 'src/bid/dto/place-bid.dto'
import { BidService } from 'src/bid/bid.service'
import { TakeAndSkipDto } from 'src/common/dto/take-and-skip.dto'

@ApiTags('Ставки')
@Controller('auctions/:auctionId/bids')
export class BidController {
  constructor(private readonly service: BidService) {}

  @Post()
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Унікальний ключ запиту (до 128 символів)' })
  @ApiOperation({ summary: 'Зробити ставку' })
  @ApiResponse({ status: 201, description: '{ bid, auction }; повтор з тим самим ключем повертає ту саму ставку' })
  @ApiResponse({ status: 400, description: 'IDEMPOTENCY_KEY_REQUIRED' })
  @ApiResponse({ status: 401, description: 'NOT_AUTHORIZED' })
  @ApiResponse({ status: 403, description: 'OWN_AUCTION: не можна ставити на власний лот' })
  @ApiResponse({ status: 404, description: 'NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description: 'AUCTION_NOT_ACTIVE | AUCTION_ENDED | BID_TOO_LOW (minAmount) | BID_CONFLICT'
  })
  @ApiResponse({ status: 422, description: 'INSUFFICIENT_FUNDS | IDEMPOTENCY_KEY_REUSED' })
  place(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: PlaceBidDto
  ) {
    return this.service.placeBid(user.id, auctionId, dto.amount, BidService.requireKey(key), dto.anonymous)
  }

  @Get()
  @UseGuards(OptionalAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Історія ставок лота (нові спочатку); анонімні без імені, `own` для авторизованого глядача'
  })
  @ApiResponse({
    status: 200,
    description: '{ items: [{ id, amount, createdAt, anonymous, bidderName, own }], total }'
  })
  history(
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Query() dto: TakeAndSkipDto,
    @CurrentUser() viewer: AuthUser | undefined
  ) {
    return this.service.history(auctionId, dto, viewer?.id)
  }
}
