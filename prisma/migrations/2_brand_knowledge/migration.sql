-- AlterTable
ALTER TABLE "brands" ADD COLUMN     "knowledge" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "knowledge_updated_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "brand_knowledge_sources" (
    "id" SERIAL NOT NULL,
    "brand_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL DEFAULT '',
    "source_url" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_knowledge_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "brand_knowledge_sources_brand" ON "brand_knowledge_sources"("brand_id");

-- AddForeignKey
ALTER TABLE "brand_knowledge_sources" ADD CONSTRAINT "brand_knowledge_sources_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
