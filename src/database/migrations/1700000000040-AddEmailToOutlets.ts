import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEmailToOutlets1700000000040 implements MigrationInterface {
  name = 'AddEmailToOutlets1700000000040';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "outlets"
      ADD COLUMN IF NOT EXISTS "email" varchar(255);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "outlets" DROP COLUMN IF EXISTS "email";
    `);
  }
}
