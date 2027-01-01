import { MigrationInterface, QueryRunner } from "typeorm";

export class LotNumber1798470731768 implements MigrationInterface {
    name = 'LotNumber1798470731768'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "auctions" ADD "number" SERIAL NOT NULL`);
        // ADD SERIAL нумерує наявні лоти в довільному порядку: перенумеровуємо за часом створення
        await queryRunner.query(
            `UPDATE "auctions" a SET "number" = n.rn FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY starts_at, id) AS rn FROM "auctions") n WHERE a.id = n.id`
        );
        await queryRunner.query(
            `SELECT setval(pg_get_serial_sequence('auctions', 'number'), COALESCE((SELECT MAX("number") FROM "auctions"), 1), (SELECT COUNT(*) > 0 FROM "auctions"))`
        );
        await queryRunner.query(`ALTER TABLE "auctions" ADD CONSTRAINT "UQ_cd325ea9c4d8d0ee28655ded88d" UNIQUE ("number")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "auctions" DROP CONSTRAINT "UQ_cd325ea9c4d8d0ee28655ded88d"`);
        await queryRunner.query(`ALTER TABLE "auctions" DROP COLUMN "number"`);
    }

}
