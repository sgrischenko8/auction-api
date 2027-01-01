import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { AuthGuard, AuthUser } from 'src/auth/auth.guard'
import { AuthService } from 'src/auth/auth.service'
import { CurrentUser } from 'src/auth/current-user.decorator'
import { LoginDto } from 'src/auth/dto/login.dto'
import { RegisterDto } from 'src/auth/dto/register.dto'

@ApiTags('Авторизація')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Реєстрація користувача' })
  @ApiResponse({ status: 201, description: 'Токен і дані користувача' })
  @ApiResponse({ status: 409, description: 'EMAIL_TAKEN' })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto)
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Вхід' })
  @ApiResponse({ status: 200, description: 'Токен і дані користувача' })
  @ApiResponse({ status: 401, description: 'NOT_AUTHORIZED' })
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto)
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Поточний користувач' })
  @ApiResponse({ status: 200, description: 'Дані користувача' })
  @ApiResponse({ status: 401, description: 'NOT_AUTHORIZED' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id)
  }
}
