import { MigrationInterface, QueryRunner } from "typeorm";

export class Bids1797537989801 implements MigrationInterface {
    name = 'Bids1797537989801'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "bids" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "auction_id" uuid NOT NULL, "bidder_id" uuid NOT NULL, "amount" bigint NOT NULL, "idempotency_key" character varying NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_7950d066d322aab3a488ac39fe5" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_9af6e61ded8f4c650310300705" ON "bids"  ("auction_id", "created_at") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_bb9a03d687da72ca78eb8640d6" ON "bids"  ("bidder_id", "idempotency_key") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_a6c0aafc91f90556c0f618246b" ON "bids"  ("auction_id", "amount") `);
        await queryRunner.query(`ALTER TABLE "bids" ADD CONSTRAINT "FK_7d24f04e55838b694acc9d35bfe" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "bids" ADD CONSTRAINT "FK_bc7e4d3d2bdc4c8d9695938d8e4" FOREIGN KEY ("bidder_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bids" DROP CONSTRAINT "FK_bc7e4d3d2bdc4c8d9695938d8e4"`);
        await queryRunner.query(`ALTER TABLE "bids" DROP CONSTRAINT "FK_7d24f04e55838b694acc9d35bfe"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a6c0aafc91f90556c0f618246b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_bb9a03d687da72ca78eb8640d6"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9af6e61ded8f4c650310300705"`);
        await queryRunner.query(`DROP TABLE "bids"`);
    }

}
