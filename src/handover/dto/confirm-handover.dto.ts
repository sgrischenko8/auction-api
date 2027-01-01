import { Matches } from 'class-validator'

export class ConfirmHandoverDto {
  /** 6-значний код видачі, який називає покупець */
  @Matches(/^\d{6}$/)
  code: string
}
