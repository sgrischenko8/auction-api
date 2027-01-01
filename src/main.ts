import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { AppModule } from 'src/app.module'
import { configureApp, setupSwagger } from 'src/app.setup'

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter())
  configureApp(app)
  setupSwagger(app)

  await app.listen(app.get(ConfigService).get<number>('port')!, '0.0.0.0')
}

void bootstrap()
