-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "primary_contact_id" UUID;

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_primary_contact_id_fkey" FOREIGN KEY ("primary_contact_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
