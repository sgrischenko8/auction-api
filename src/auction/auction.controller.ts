import { Body, Controller, Get, MessageEvent, Param, ParseUUIDPipe, Post, Query, Sse, UseGuards } from '@nestjs/common'
import { Observable } from 'rxjs'
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { AuctionService } from 'src/auction/auction.service'
import { CreateAuctionDto } from 'src/auction/dto/create-auction.dto'
import { ListAuctionsDto } from 'src/auction/dto/list-auctions.dto'
import { AuthGuard, AuthUser, OptionalAuthGuard } from 'src/auth/auth.guard'
import { CurrentUser } from 'src/auth/current-user.decorator'

@ApiTags('Лоти')
@Controller('auctions')
export class AuctionController {
  constructor(private readonly service: AuctionService) {}

  @Post()
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Створити лот (одразу активний)' })
  @ApiResponse({ status: 201, description: 'Створений лот' })
  @ApiResponse({ status: 400, description: 'NOT_CREATED: завершення має бути щонайменше через хвилину' })
  @ApiResponse({ status: 401, description: 'NOT_AUTHORIZED' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAuctionDto) {
    return this.service.create(user.id, dto)
  }

  @Get()
  @UseGuards(OptionalAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Список лотів (з токеном: `isLeader` для глядача)' })
  @ApiResponse({ status: 200, description: '{ items, total }' })
  list(@Query() dto: ListAuctionsDto, @CurrentUser() viewer: AuthUser | undefined) {
    return this.service.list(dto, viewer?.id)
  }

  @Sse(':id/events')
  @ApiOperation({
    summary: 'SSE-потік подій лота',
    description:
      'Події: snapshot (поточний стан, одразу), bid (нова ставка), ' +
      'ended (лот завершено; без переможця потік закривається), ' +
      'delivered (продавець підтвердив передачу, потік закривається), ' +
      'ping (кожні 15 с)'
  })
  @ApiResponse({ status: 200, description: 'text/event-stream' })
  @ApiResponse({ status: 404, description: 'NOT_FOUND' })
  events(@Param('id', ParseUUIDPipe) id: string): Promise<Observable<MessageEvent>> {
    return this.service.stream(id)
  }

  @Get(':id')
  @UseGuards(OptionalAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Лот за id (з токеном: `isLeader` для глядача)' })
  @ApiResponse({ status: 200, description: 'Лот' })
  @ApiResponse({ status: 404, description: 'NOT_FOUND' })
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() viewer: AuthUser | undefined) {
    return this.service.view(id, viewer?.id)
  }
}
