import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { LoginDto } from 'src/auth/dto/login.dto'
import { RegisterDto } from 'src/auth/dto/register.dto'
import { PG_UNIQUE_VIOLATION } from 'src/common/constants'
import { hashPassword, verifyPassword } from 'src/auth/password.util'
import { User } from 'src/user/entities/user.entity'

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService
  ) {}

  async register(dto: RegisterDto) {
    const user = this.users.create({
      email: dto.email,
      name: dto.name,
      passwordHash: await hashPassword(dto.password),
      balance: this.config.getOrThrow<number>('demoBalance')
    })
    try {
      await this.users.insert(user)
      // Після INSERT bigint-поля приходять сирим рядком; перечитуємо, щоб пройти через transformer (числа)
      Object.assign(user, await this.users.findOneByOrFail({ id: user.id }))
    } catch (e) {
      // Унікальність гарантує БД, а не попередня перевірка: інакше два паралельні запити пройдуть її обидва
      if (e?.driverError?.code === PG_UNIQUE_VIOLATION) throw new ConflictException('EMAIL_TAKEN')
      throw e
    }
    return this.issueToken(user)
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOne({ where: { email: dto.email } })
    // Однакова помилка для невірного email і пароля, щоб не розкривати наявність акаунта
    if (!user || !(await verifyPassword(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('NOT_AUTHORIZED')
    }
    return this.issueToken(user)
  }

  async me(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } })
    if (!user) throw new UnauthorizedException('NOT_AUTHORIZED')
    return this.toPublic(user)
  }

  private async issueToken(user: User) {
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user: this.toPublic(user) }
  }

  private toPublic(user: User) {
    const operators = this.config.getOrThrow<string[]>('operatorEmails')
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      balance: user.balance,
      reserved: user.reserved,
      isOperator: operators.includes(user.email.toLowerCase())
    }
  }
}
