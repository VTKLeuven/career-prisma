-- Postgres does not index foreign keys by itself, so every response list,
-- count and "has this company answered" check read the whole table. Additive
-- only; the tables are small enough that a plain CREATE INDEX is instant.

-- CreateIndex
CREATE INDEX "form_responses_form_version_id_idx" ON "form_responses"("form_version_id");

-- CreateIndex
CREATE INDEX "form_responses_company_id_idx" ON "form_responses"("company_id");

-- CreateIndex
CREATE INDEX "form_versions_form_id_idx" ON "form_versions"("form_id");
