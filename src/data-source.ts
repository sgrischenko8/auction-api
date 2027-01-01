import 'dotenv/config'
import 'reflect-metadata'
import { DataSource } from 'typeorm'
import configuration from 'src/config/configuration'

const { db } = configuration()

export default new DataSource({
  type: 'postgres',
  ...db,
  entities: ['src/**/*.entity.ts'],
  migrations: ['src/migrations/*.ts']
})
