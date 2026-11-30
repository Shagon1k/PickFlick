ALTER TABLE "Club" ADD COLUMN "lastActivityAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Preserve the most recent meaningful activity; automatic phase/cache updates are excluded.
UPDATE "Club" c SET "lastActivityAt" = GREATEST(
    c."createdAt",
    (SELECT MAX(a."createdAt") FROM "ClubAuditEvent" a WHERE a."clubId" = c.id AND a.changed),
    (SELECT MAX(n."submittedAt") FROM "Nomination" n JOIN "Session" s ON s.id = n."sessionId" WHERE s."clubId" = c.id),
    (SELECT MAX(b."submittedAt") FROM "SelectionBallot" b JOIN "Session" s ON s.id = b."sessionId" WHERE s."clubId" = c.id),
    (SELECT MAX(r."submittedAt") FROM "SessionRating" r JOIN "Session" s ON s.id = r."sessionId" WHERE s."clubId" = c.id)
);

CREATE INDEX "Club_lifecycle_lastActivityAt_idx" ON "Club"("lifecycle", "lastActivityAt");

CREATE TABLE "ClubInactivityDecision" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "clubId" UUID NOT NULL REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "activityAt" TIMESTAMPTZ(3) NOT NULL,
    "graceDays" INTEGER NOT NULL CHECK ("graceDays" IN (180, 360)),
    "stage" VARCHAR(10) NOT NULL CHECK ("stage" IN ('WARNING', 'ARCHIVED')),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubInactivityDecision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClubInactivityDecision_clubId_activityAt_graceDays_stage_key"
    ON "ClubInactivityDecision"("clubId", "activityAt", "graceDays", "stage");
