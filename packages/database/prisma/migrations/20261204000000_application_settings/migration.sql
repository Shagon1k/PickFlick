ALTER TYPE "AdminAuditAction" ADD VALUE 'SETTINGS_UPDATED';
ALTER TABLE "AdminAuditEvent"
    ADD COLUMN "settingsBefore" JSONB,
    ADD COLUMN "settingsAfter" JSONB,
    ADD COLUMN "settingsRevision" INTEGER;
CREATE TABLE "ApplicationSettings" (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    "allowRegistrations" BOOLEAN NOT NULL DEFAULT true,
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "freeMemberLimit" INTEGER NOT NULL DEFAULT 8 CHECK ("freeMemberLimit" BETWEEN 2 AND 50),
    "catalogRefreshHours" INTEGER NOT NULL DEFAULT 24 CHECK ("catalogRefreshHours" IN (12, 24, 48)),
    "auditRetentionDays" INTEGER NOT NULL DEFAULT 90 CHECK ("auditRetentionDays" IN (30, 60, 90)),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "ApplicationSettings" (id) VALUES (1);
CREATE TABLE "AdminAuditCleanup" (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    "lastCompletedAt" TIMESTAMPTZ(3),
    "deletedEvents" INTEGER NOT NULL DEFAULT 0
);
INSERT INTO "AdminAuditCleanup" (id) VALUES (1);
ALTER TABLE "Club" ADD COLUMN "freeMemberLimit" INTEGER NOT NULL DEFAULT 8
    CHECK ("freeMemberLimit" BETWEEN 2 AND 50);

-- Snapshot the default for every new Club, including Clubs initially on Pro.
CREATE FUNCTION snapshot_free_member_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT "freeMemberLimit" INTO NEW."freeMemberLimit" FROM "ApplicationSettings" WHERE id = 1 FOR SHARE;
    RETURN NEW;
END $$;
CREATE TRIGGER club_free_member_limit BEFORE INSERT ON "Club"
    FOR EACH ROW EXECUTE FUNCTION snapshot_free_member_limit();

-- Callbacks already in flight cannot create accounts after registration closes.
CREATE FUNCTION require_open_registration() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE settings "ApplicationSettings";
BEGIN
    SELECT * INTO STRICT settings FROM "ApplicationSettings" WHERE id = 1 FOR SHARE;
    IF NOT settings."allowRegistrations" OR settings."maintenanceMode" THEN
        RAISE EXCEPTION 'Registration unavailable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER user_registration_open BEFORE INSERT ON "User"
    FOR EACH ROW EXECUTE FUNCTION require_open_registration();

-- Existing session refreshes remain available during maintenance. Suspension still blocks both.
CREATE OR REPLACE FUNCTION require_active_session_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner "User"; is_maintenance BOOLEAN;
BEGIN
    SELECT * INTO owner FROM "User" WHERE id = NEW."userId" FOR SHARE;
    IF owner.status IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'Account unavailable' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'INSERT' THEN
        SELECT "maintenanceMode" INTO STRICT is_maintenance FROM "ApplicationSettings" WHERE id = 1 FOR SHARE;
        IF is_maintenance AND owner."appRole" <> 'APP_ADMIN' THEN
            RAISE EXCEPTION 'Sign-in unavailable during maintenance' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
