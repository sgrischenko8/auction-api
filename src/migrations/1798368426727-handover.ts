import { MigrationInterface, QueryRunner } from "typeorm";

export class Handover1798368426727 implements MigrationInterface {
    name = 'Handover1798368426727'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."auctions_fulfillment_enum" AS ENUM('none', 'pending', 'delivered')`);
        await queryRunner.query(`ALTER TABLE "auctions" ADD "fulfillment" "public"."auctions_fulfillment_enum" NOT NULL DEFAULT 'none'`);
        await queryRunner.query(`ALTER TABLE "auctions" ADD "handover_attempts" integer NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "auctions" ADD "delivered_at" TIMESTAMP WITH TIME ZONE`);
        // Лоти, завершені до появи ескроу, уже розраховані (гроші переведено завершувачем): позначаємо їх переданими
        await queryRunner.query(
            `UPDATE "auctions" SET "fulfillment" = 'delivered', "delivered_at" = "ends_at" WHERE "status" = 'ended' AND "current_bidder_id" IS NOT NULL`
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "auctions" DROP COLUMN "delivered_at"`);
        await queryRunner.query(`ALTER TABLE "auctions" DROP COLUMN "handover_attempts"`);
        await queryRunner.query(`ALTER TABLE "auctions" DROP COLUMN "fulfillment"`);
        await queryRunner.query(`DROP TYPE "public"."auctions_fulfillment_enum"`);
    }

}
