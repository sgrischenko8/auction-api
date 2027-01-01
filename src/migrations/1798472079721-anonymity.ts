import { MigrationInterface, QueryRunner } from "typeorm";

export class Anonymity1798472079721 implements MigrationInterface {
    name = 'Anonymity1798472079721'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bids" ADD "anonymous" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "bids" ADD "anonymity_fee" bigint NOT NULL DEFAULT '0'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bids" DROP COLUMN "anonymity_fee"`);
        await queryRunner.query(`ALTER TABLE "bids" DROP COLUMN "anonymous"`);
    }

}
