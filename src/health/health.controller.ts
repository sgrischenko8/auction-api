import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  @ApiOperation({ summary: 'Перевірка стану сервісу та БД' })
  @ApiResponse({ status: 200, description: 'ok' })
  async check() {
    await this.dataSource.query('SELECT 1')
    return { status: 'ok' }
  }
}
