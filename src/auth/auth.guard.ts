import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { FastifyRequest } from 'fastify'

export interface AuthUser {
  id: string
}

export type AuthRequest = FastifyRequest & { user?: AuthUser }

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>()
    const [type, token] = (req.headers.authorization ?? '').split(' ')
    if (type !== 'Bearer' || !token) throw new UnauthorizedException('NOT_AUTHORIZED')
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token)
      req.user = { id: payload.sub }
    } catch {
      throw new UnauthorizedException('NOT_AUTHORIZED')
    }
    return true
  }
}

/**
 * Для публічних ендпоінтів, яким потрібно знати глядача (чи він лідер, чи його ставки). Без токена, з простроченим
 * або з хибним токеном запит лишається анонімним, а не відхиляється.
 */
@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>()
    const [type, token] = (req.headers.authorization ?? '').split(' ')
    if (type === 'Bearer' && token) {
      try {
        req.user = { id: (await this.jwt.verifyAsync<{ sub: string }>(token)).sub }
      } catch {
        // анонімний глядач
      }
    }
    return true
  }
}
