import { MigrationInterface, QueryRunner } from 'typeorm'

export class Init1797537767667 implements MigrationInterface {
  name = 'Init1797537767667'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "password_hash" character varying NOT NULL, "name" character varying NOT NULL, "balance" bigint NOT NULL DEFAULT '0', "reserved" bigint NOT NULL DEFAULT '0', "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`
    )
    await queryRunner.query(`CREATE TYPE "public"."auctions_status_enum" AS ENUM('draft', 'active', 'ended')`)
    await queryRunner.query(
      `CREATE TABLE "auctions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying NOT NULL, "description" text NOT NULL DEFAULT '', "status" "public"."auctions_status_enum" NOT NULL DEFAULT 'draft', "starting_price" bigint NOT NULL, "current_price" bigint NOT NULL, "min_step" bigint NOT NULL DEFAULT '100', "seller_id" uuid NOT NULL, "current_bidder_id" uuid, "starts_at" TIMESTAMP WITH TIME ZONE NOT NULL, "ends_at" TIMESTAMP WITH TIME ZONE NOT NULL, "version" integer NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "CHK_6b3b8f95234712f2b264e29010" CHECK ("current_price" >= "starting_price"), CONSTRAINT "PK_87d2b34d4829f0519a5c5570368" PRIMARY KEY ("id"))`
    )
    await queryRunner.query(`CREATE INDEX "IDX_875e45f181471e4367a0941b0c" ON "auctions"  ("status", "ends_at") `)
    await queryRunner.query(
      `ALTER TABLE "auctions" ADD CONSTRAINT "FK_0cc14a58a02d6cf816e906d2c6b" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`
    )
    await queryRunner.query(
      `ALTER TABLE "auctions" ADD CONSTRAINT "FK_47b8a3410fea524bf093f886a6c" FOREIGN KEY ("current_bidder_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "auctions" DROP CONSTRAINT "FK_47b8a3410fea524bf093f886a6c"`)
    await queryRunner.query(`ALTER TABLE "auctions" DROP CONSTRAINT "FK_0cc14a58a02d6cf816e906d2c6b"`)
    await queryRunner.query(`DROP INDEX "public"."IDX_875e45f181471e4367a0941b0c"`)
    await queryRunner.query(`DROP TABLE "auctions"`)
    await queryRunner.query(`DROP TYPE "public"."auctions_status_enum"`)
    await queryRunner.query(`DROP TABLE "users"`)
  }
}
