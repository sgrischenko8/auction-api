import { createParamDecorator, ExecutionContext } from '@nestjs/common'
import { AuthRequest, AuthUser } from 'src/auth/auth.guard'

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser =>
    context.switchToHttp().getRequest<AuthRequest>().user as AuthUser
)
