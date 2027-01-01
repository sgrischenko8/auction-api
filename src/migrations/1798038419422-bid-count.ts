import { MigrationInterface, QueryRunner } from "typeorm";

export class BidCount1798038419422 implements MigrationInterface {
    name = 'BidCount1798038419422'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "auctions" ADD "bid_count" integer NOT NULL DEFAULT '0'`);
        // Наявні лоти: лічильник відповідає реальній кількості ставок
        await queryRunner.query(
            `UPDATE "auctions" a SET "bid_count" = (SELECT count(*) FROM "bids" b WHERE b."auction_id" = a."id")`
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "auctions" DROP COLUMN "bid_count"`);
    }

}
