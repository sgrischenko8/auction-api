const configuration = () => ({
  demoBalance: 1000000, // стартовий баланс нового користувача для демо, у копійках
  jwt: {
    secret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
    expiresInSec: parseInt(process.env.JWT_EXPIRES_IN_SEC ?? '86400', 10)
  },
  finalizerIntervalMs: parseInt(process.env.FINALIZER_INTERVAL_MS ?? '5000', 10), // 0 вимикає завершувач
  runMigrations: process.env.RUN_MIGRATIONS !== 'false', // e2e запускають міграції окремо через CLI
  // Секрет, з якого виводяться коди видачі; у проді обов'язково замінити
  handoverSecret: process.env.HANDOVER_SECRET ?? 'dev-handover-secret-change-me',
  // Скільки діб лот зберігається на площадці після завершення аукціону; потім переходить у її власність
  pickupDays: parseInt(process.env.PICKUP_DAYS ?? '10', 10),
  // Оператори площадки (email через кому): лише вони підтверджують видачу лота за кодом
  operatorEmails: (process.env.OPERATOR_EMAILS ?? 'operator@auction.local')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  // Плата за анонімну участь у лоті, у копійках: одноразово на лот, не повертається
  anonymityFee: parseInt(process.env.ANONYMITY_FEE ?? '5000', 10),
  port: parseInt(process.env.PORT ?? '3000', 10),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USER ?? 'auction',
    password: process.env.DB_PASSWORD ?? 'auction',
    database: process.env.DB_NAME ?? 'auction'
  }
})

export default configuration
export type DbConfig = ReturnType<typeof configuration>['db']
