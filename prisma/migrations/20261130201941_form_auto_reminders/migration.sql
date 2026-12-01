-- AlterTable
ALTER TABLE "forms" ADD COLUMN     "reminder_settings" JSONB;

-- CreateTable
CREATE TABLE "form_reminder_sends" (
    "id" SERIAL NOT NULL,
    "form_id" INTEGER NOT NULL,
    "company_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "form_reminder_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "form_reminder_sends_form_id_company_id_key" ON "form_reminder_sends"("form_id", "company_id");

-- AddForeignKey
ALTER TABLE "form_reminder_sends" ADD CONSTRAINT "form_reminder_sends_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "forms"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "form_reminder_sends" ADD CONSTRAINT "form_reminder_sends_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
