-- CreateEnum
CREATE TYPE "TemplateStyle" AS ENUM ('cinematic', 'energetic', 'aesthetic', 'minimal', 'vlog', 'hype');

-- CreateTable
CREATE TABLE "Template" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "thumbnailUrl" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "style" "TemplateStyle" NOT NULL,
    "presetId" TEXT NOT NULL,
    "tags" TEXT[],
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "price" DOUBLE PRECISION,
    "creatorId" TEXT,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "rating" DOUBLE PRECISION,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserStylePreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "styleFrequency" JSONB NOT NULL DEFAULT '{}',
    "pacingFrequency" JSONB NOT NULL DEFAULT '{}',
    "colorFrequency" JSONB NOT NULL DEFAULT '{}',
    "musicFrequency" JSONB NOT NULL DEFAULT '{}',
    "viralModeUsages" INTEGER NOT NULL DEFAULT 0,
    "regenerationCount" INTEGER NOT NULL DEFAULT 0,
    "captionEditCount" INTEGER NOT NULL DEFAULT 0,
    "totalJobs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserStylePreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Template_category_idx" ON "Template"("category");

-- CreateIndex
CREATE INDEX "Template_style_idx" ON "Template"("style");

-- CreateIndex
CREATE INDEX "Template_isPublic_usageCount_idx" ON "Template"("isPublic", "usageCount" DESC);

-- CreateIndex
CREATE INDEX "Template_creatorId_idx" ON "Template"("creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "UserStylePreference_userId_key" ON "UserStylePreference"("userId");

-- CreateIndex
CREATE INDEX "UserEvent_userId_createdAt_idx" ON "UserEvent"("userId", "createdAt" DESC);
