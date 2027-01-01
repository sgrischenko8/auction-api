import { ValueTransformer } from 'typeorm'

/** Гроші зберігаються цілими в мінімальних одиницях (копійки) як bigint; pg повертає bigint рядком. */
export const moneyTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) => (value === null || value === undefined ? value : Number(value))
}
