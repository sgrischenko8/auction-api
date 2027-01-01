import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { AuthGuard, AuthUser } from 'src/auth/auth.guard'
import { CurrentUser } from 'src/auth/current-user.decorator'
import { ConfirmHandoverDto } from 'src/handover/dto/confirm-handover.dto'
import { HandoverService } from 'src/handover/handover.service'

@ApiTags('Передача лота')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('auctions/:auctionId/handover')
export class HandoverController {
  constructor(private readonly service: HandoverService) {}

  @Get()
  @ApiOperation({ summary: 'Стан видачі лота: переможцю з кодом, оператору зі спробами, продавцю лише статус' })
  @ApiResponse({
    status: 200,
    description:
      '{ role: winner | operator | seller, fulfillment, pickupDeadline } + code (winner) або attemptsLeft (operator)'
  })
  @ApiResponse({ status: 401, description: 'NOT_AUTHORIZED' })
  @ApiResponse({ status: 403, description: 'NOT_PARTICIPANT: лише переможець, оператор і продавець' })
  @ApiResponse({ status: 404, description: 'NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'HANDOVER_NOT_AVAILABLE: лот не завершено або без переможця' })
  view(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    return this.service.view(user.id, auctionId)
  }

  @Post('confirm')
  @HttpCode(200)
  @ApiOperation({ summary: 'Оператор площадки видає лот за кодом переможця; кошти зараховуються продавцю' })
  @ApiResponse({ status: 200, description: '{ fulfillment: "delivered" }; повторний виклик безпечний' })
  @ApiResponse({ status: 401, description: 'NOT_AUTHORIZED' })
  @ApiResponse({ status: 403, description: 'NOT_OPERATOR: лише оператор площадки' })
  @ApiResponse({ status: 404, description: 'NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'HANDOVER_NOT_AVAILABLE або PICKUP_EXPIRED (строк зберігання минув)' })
  @ApiResponse({ status: 422, description: 'WRONG_CODE (attemptsLeft)' })
  @ApiResponse({ status: 423, description: 'HANDOVER_LOCKED: вичерпано спроби' })
  confirm(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Body() dto: ConfirmHandoverDto
  ) {
    return this.service.confirm(user.id, auctionId, dto.code)
  }
}
