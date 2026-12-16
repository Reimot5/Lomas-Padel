-- Lo publicado de cada partido queda aparte de lo que se edita en la grilla.
ALTER TABLE "match"
  ADD COLUMN "pub_court_id" INTEGER,
  ADD COLUMN "pub_date" DATE,
  ADD COLUMN "pub_start_min" INTEGER,
  ADD COLUMN "changed_at" TIMESTAMP(3),
  ADD COLUMN "prev_court_id" INTEGER,
  ADD COLUMN "prev_date" DATE,
  ADD COLUMN "prev_start_min" INTEGER;

-- Lo que ya estaba publicado sigue igual: se toma como versión publicada el horario actual.
UPDATE "match" m
SET "pub_court_id" = m."court_id", "pub_date" = m."date", "pub_start_min" = m."start_min"
FROM "tournament" t
WHERE (m."phase" = 'ZONE' AND t."schedule_published") OR (m."phase" <> 'ZONE' AND t."bracket_published");
