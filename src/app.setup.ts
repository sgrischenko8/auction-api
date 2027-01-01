import { ValidationPipe } from '@nestjs/common'
import { NestFastifyApplication } from '@nestjs/platform-fastify'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'

/** Спільне налаштування застосунку для main.ts і e2e-тестів, щоб тести йшли тим самим шляхом, що й прод */
export function configureApp(app: NestFastifyApplication) {
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  app.enableShutdownHooks()
}

export function setupSwagger(app: NestFastifyApplication) {
  const swaggerConfig = new DocumentBuilder().setTitle('Auction API').setVersion('0.1').addBearerAuth().build()
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swaggerConfig))
}
