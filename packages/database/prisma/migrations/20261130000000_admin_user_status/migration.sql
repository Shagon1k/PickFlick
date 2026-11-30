CREATE TYPE "AdminAuditAction" AS ENUM ('USER_SUSPENDED', 'USER_REINSTATED');
-- Keep audit evidence independent of account deletion without copying profile data.
CREATE TABLE "AdminAuditEvent" (
    "id" UUID PRIMARY KEY,
    "actorId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "action" "AdminAuditAction" NOT NULL,
    "changed" BOOLEAN NOT NULL,
    "revokedSessions" INTEGER NOT NULL CHECK ("revokedSessions" >= 0),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AdminAuditEvent_targetId_createdAt_idx" ON "AdminAuditEvent"("targetId", "createdAt");
CREATE INDEX "AdminAuditEvent_createdAt_idx" ON "AdminAuditEvent"("createdAt");
CREATE FUNCTION preserve_admin_audit_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Admin audit events are immutable' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER admin_audit_immutable BEFORE UPDATE ON "AdminAuditEvent"
    FOR EACH ROW EXECUTE FUNCTION preserve_admin_audit_event();

-- Serialize session creation/refresh with suspension, including callbacks already in flight.
CREATE FUNCTION require_active_session_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_status "UserStatus";
BEGIN
    SELECT status INTO owner_status FROM "User" WHERE id = NEW."userId" FOR SHARE;
    IF owner_status IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'Account unavailable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER auth_session_active_owner ON "AuthSession";
CREATE TRIGGER auth_session_active_owner BEFORE INSERT OR UPDATE ON "AuthSession"
    FOR EACH ROW EXECUTE FUNCTION require_active_session_owner();
