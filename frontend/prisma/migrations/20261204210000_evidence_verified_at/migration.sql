-- Evidence is only usable once the server re-hashed the stored object.
ALTER TABLE "EvidenceFile" ADD COLUMN "verifiedAt" TIMESTAMP(3);
