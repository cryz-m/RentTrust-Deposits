import { PROPERTY_TYPES, parsePropertyDescription, type PropertyType } from "../properties/service.ts";

export interface CatalogPropertyRecord {
  id: string; hostId: string; name: string; type: string; description: string | null; address: string | null;
  currency: string; defaultDepositAmount: unknown; reviewWindowHours: number; isActive: boolean; isPublic: boolean;
  accessibilityFeatures?: string[] | null; accessibilityNotes?: string | null;
}

/** Public-safe view of a property: no host id and no internal checkout inventory. */
export interface PublicPropertyDto {
  id: string; name: string; type: string; address: string | null; currency: string;
  defaultDepositAmount: number | null; reviewWindowHours: number;
  metadata: { summary?: string; photoUrl?: string; coveredConcepts?: string[]; galleryPhotos?: string[] };
  accessibility: { features: string[]; notes: string | null };
}

export interface CatalogFilters { type?: string; query?: string }

export interface CatalogDeps { db?: { property: {
  findMany(args: { where: { isActive: true; isPublic: true; type?: PropertyType }; orderBy: { createdAt: "desc" } }): Promise<CatalogPropertyRecord[]>;
  findUnique(args: { where: { id: string } }): Promise<CatalogPropertyRecord | null>;
}; }; }

async function getDb(deps?: CatalogDeps) {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<CatalogDeps["db"]>);
}

export function toPublicProperty(r: CatalogPropertyRecord): PublicPropertyDto {
  const { summary, photoUrl, coveredConcepts, galleryPhotos } = parsePropertyDescription(r.description);
  return {
    id: r.id, name: r.name, type: r.type, address: r.address, currency: r.currency,
    defaultDepositAmount: r.defaultDepositAmount == null ? null : Number(r.defaultDepositAmount),
    reviewWindowHours: r.reviewWindowHours,
    accessibility: { features: Array.isArray(r.accessibilityFeatures) ? r.accessibilityFeatures : [], notes: r.accessibilityNotes ?? null },
    metadata: { ...(summary ? { summary } : {}), ...(photoUrl ? { photoUrl } : {}), ...(coveredConcepts ? { coveredConcepts } : {}), ...(galleryPhotos ? { galleryPhotos } : {}) },
  };
}

export function isPubliclyListed(r: CatalogPropertyRecord | null): r is CatalogPropertyRecord {
  return Boolean(r && r.isActive && r.isPublic);
}

export async function listPublicProperties(filters: CatalogFilters, deps?: CatalogDeps): Promise<PublicPropertyDto[]> {
  const type = PROPERTY_TYPES.includes(filters.type as PropertyType) ? (filters.type as PropertyType) : undefined;
  const db = await getDb(deps);
  const rows = await db.property.findMany({ where: { isActive: true, isPublic: true, ...(type ? { type } : {}) }, orderBy: { createdAt: "desc" } });
  const q = filters.query?.trim().toLowerCase();
  const matches = q ? rows.filter((r) => `${r.name} ${r.address ?? ""}`.toLowerCase().includes(q)) : rows;
  return matches.map(toPublicProperty);
}

export async function getPublicProperty(id: string, deps?: CatalogDeps): Promise<PublicPropertyDto | null> {
  const db = await getDb(deps);
  const row = await db.property.findUnique({ where: { id } });
  return isPubliclyListed(row) ? toPublicProperty(row) : null;
}
