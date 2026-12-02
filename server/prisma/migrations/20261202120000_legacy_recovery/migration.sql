-- Explicit legacy recovery creates a NEW record linked to the old one. The old
-- row is never mutated or rebound. A unique nullable link makes the recovery
-- flow idempotent, including concurrent requests.
ALTER TABLE "conversation" ADD COLUMN "recoveredFromConversationId" TEXT;

CREATE UNIQUE INDEX "conversation_recoveredFromConversationId_key"
ON "conversation"("recoveredFromConversationId");

ALTER TABLE "learning_artifact" ADD COLUMN "recoveredFromArtifactId" TEXT;

CREATE UNIQUE INDEX "learning_artifact_recoveredFromArtifactId_key"
ON "learning_artifact"("recoveredFromArtifactId");
