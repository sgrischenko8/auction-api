import { MigrationInterface, QueryRunner } from "typeorm";

export class LotStorage1798560000000 implements MigrationInterface {
    name = 'LotStorage1798560000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TYPE "public"."auctions_fulfillment_enum" ADD VALUE 'forfeited'`);
        await queryRunner.query(`ALTER TABLE "auctions" ADD "pickup_deadline" TIMESTAMP WITH TIME ZONE`);
        // Лоти, що вже чекають видачі, отримують стандартний строк зберігання: 10 діб від кінця аукціону
        await queryRunner.query(`UPDATE "auctions" SET "pickup_deadline" = "ends_at" + interval '10 days' WHERE "fulfillment" = 'pending'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "auctions" DROP COLUMN "pickup_deadline"`);
        // Значення enum у Postgres не видаляється: 'forfeited' лишається в типі
    }

}
