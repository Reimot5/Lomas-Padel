-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "tournament_status" AS ENUM ('SETUP', 'ZONES', 'BRACKET', 'FINISHED');

-- CreateEnum
CREATE TYPE "match_phase" AS ENUM ('ZONE', 'PRELIM', 'ROUND_OF_16', 'QUARTER', 'SEMI', 'FINAL');

-- CreateEnum
CREATE TYPE "match_status" AS ENUM ('PENDING', 'SCHEDULED', 'PLAYED', 'WALKOVER');

-- CreateTable
CREATE TABLE "admin_user" (
    "id" SERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE,
    "end_date" DATE,
    "slot_minutes" INTEGER NOT NULL DEFAULT 90,
    "min_rest_minutes" INTEGER NOT NULL DEFAULT 90,
    "status" "tournament_status" NOT NULL DEFAULT 'SETUP',
    "schedule_published" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zone" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pair" (
    "id" SERIAL NOT NULL,
    "player1" TEXT NOT NULL,
    "player2" TEXT NOT NULL,
    "seed" INTEGER,
    "zone_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pair_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pair_availability" (
    "id" SERIAL NOT NULL,
    "pair_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "start_min" INTEGER NOT NULL,
    "end_min" INTEGER NOT NULL,

    CONSTRAINT "pair_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "court" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "court_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "court_availability" (
    "id" SERIAL NOT NULL,
    "court_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "start_min" INTEGER NOT NULL,
    "end_min" INTEGER NOT NULL,

    CONSTRAINT "court_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match" (
    "id" SERIAL NOT NULL,
    "phase" "match_phase" NOT NULL,
    "zone_id" INTEGER,
    "bracket_pos" INTEGER,
    "pair1_id" INTEGER,
    "pair2_id" INTEGER,
    "court_id" INTEGER,
    "date" DATE,
    "start_min" INTEGER,
    "status" "match_status" NOT NULL DEFAULT 'PENDING',
    "winner_id" INTEGER,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_set" (
    "id" SERIAL NOT NULL,
    "match_id" INTEGER NOT NULL,
    "set_number" INTEGER NOT NULL,
    "games_pair1" INTEGER NOT NULL,
    "games_pair2" INTEGER NOT NULL,

    CONSTRAINT "match_set_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_user_username_key" ON "admin_user"("username");

-- CreateIndex
CREATE UNIQUE INDEX "zone_name_key" ON "zone"("name");

-- CreateIndex
CREATE INDEX "pair_availability_pair_id_idx" ON "pair_availability"("pair_id");

-- CreateIndex
CREATE UNIQUE INDEX "court_name_key" ON "court"("name");

-- CreateIndex
CREATE INDEX "court_availability_court_id_idx" ON "court_availability"("court_id");

-- CreateIndex
CREATE INDEX "match_zone_id_idx" ON "match"("zone_id");

-- CreateIndex
CREATE INDEX "match_date_start_min_idx" ON "match"("date", "start_min");

-- CreateIndex
CREATE UNIQUE INDEX "match_set_match_id_set_number_key" ON "match_set"("match_id", "set_number");

-- AddForeignKey
ALTER TABLE "pair" ADD CONSTRAINT "pair_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pair_availability" ADD CONSTRAINT "pair_availability_pair_id_fkey" FOREIGN KEY ("pair_id") REFERENCES "pair"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "court_availability" ADD CONSTRAINT "court_availability_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "court"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match" ADD CONSTRAINT "match_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match" ADD CONSTRAINT "match_pair1_id_fkey" FOREIGN KEY ("pair1_id") REFERENCES "pair"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match" ADD CONSTRAINT "match_pair2_id_fkey" FOREIGN KEY ("pair2_id") REFERENCES "pair"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match" ADD CONSTRAINT "match_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "court"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match" ADD CONSTRAINT "match_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "pair"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_set" ADD CONSTRAINT "match_set_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

