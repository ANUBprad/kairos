-- Bind each conversation to the one document it was grounded in. Existing
-- conversations stay null and are deliberately not reusable for a new source.
ALTER TABLE "conversation" ADD COLUMN "sourceId" TEXT;

CREATE INDEX "conversation_workspaceId_sourceId_idx"
ON "conversation"("workspaceId", "sourceId");

ALTER TABLE "conversation"
ADD CONSTRAINT "conversation_sourceId_fkey"
FOREIGN KEY ("sourceId") REFERENCES "source"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
