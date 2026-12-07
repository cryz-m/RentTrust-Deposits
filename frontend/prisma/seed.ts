/**
 * Demo catalog seed: public Costa Rica listings with stock photos (Unsplash license).
 * Idempotent: hosts are upserted by email and properties by fixed id, so it can run repeatedly.
 * Run with: pnpm db:seed
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client/client.ts";
import { getDefaultReviewWindowHours, serializePropertyDescription, type PropertyType } from "../server/properties/service.ts";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to run the seed.");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const photo = (id: string) => `https://images.unsplash.com/${id}?w=1200&q=80&auto=format&fit=crop`;

const HOSTS = [
  { key: "pacifico", email: "anfitrion.pacifico@renttrust.test", name: "Casa Pacífico Rentals" },
  { key: "volcan", email: "anfitrion.volcan@renttrust.test", name: "Arenal Stays" },
  { key: "caribe", email: "anfitrion.caribe@renttrust.test", name: "Caribe Sur Collective" },
] as const;

type SeedProperty = {
  id: string; host: (typeof HOSTS)[number]["key"]; name: string; type: PropertyType; address: string;
  deposit: number; summary: string; photoId: string; coveredConcepts: string[];
};

const PROPERTIES: SeedProperty[] = [
  {
    id: "seed-prop-tamarindo-ocean-villa", host: "pacifico", type: "VACATION_RENTAL", deposit: 500,
    name: "Villa Oceanía con piscina infinita", address: "Tamarindo, Guanacaste",
    summary: "Villa de 4 habitaciones a 5 minutos caminando de la playa. Piscina infinita con vista al Pacífico, cocina equipada, A/C en todo el espacio y terraza para atardeceres.",
    photoId: "photo-1613490493576-7fde63acd811", coveredConcepts: ["Mobiliario", "Electrodomésticos", "Piscina", "Ropa de cama"],
  },
  {
    id: "seed-prop-santa-teresa-surf-loft", host: "pacifico", type: "AIRBNB", deposit: 200,
    name: "Loft surfero en Santa Teresa", address: "Santa Teresa, Puntarenas",
    summary: "Loft tropical de diseño abierto, rodeado de jungla y a 300 m de los mejores picos de surf. Ideal para parejas y nómadas digitales: Wi‑Fi de fibra y escritorio.",
    photoId: "photo-1602002418082-a4443e081dd1", coveredConcepts: ["Mobiliario", "Equipo de cocina", "Tablas de surf"],
  },
  {
    id: "seed-prop-nosara-jungle-casita", host: "pacifico", type: "AIRBNB", deposit: 180,
    name: "Casita de la selva en Nosara", address: "Playa Guiones, Nosara",
    summary: "Casita de madera entre monos aulladores, con deck de yoga y ducha al aire libre. A minutos de Playa Guiones y de los mejores cafés de Nosara.",
    photoId: "photo-1510798831971-661eb04b3739", coveredConcepts: ["Mobiliario", "Deck de yoga", "Ropa de cama"],
  },
  {
    id: "seed-prop-papagayo-boutique-hotel", host: "pacifico", type: "HOTEL", deposit: 150,
    name: "Hotel boutique Bahía Papagayo", address: "Golfo de Papagayo, Guanacaste",
    summary: "Suites frente al mar con balcón privado, desayuno incluido y acceso a club de playa. Servicio de concierge para tours de snorkel y pesca.",
    photoId: "photo-1566073771259-6a8506099945", coveredConcepts: ["Minibar", "Amenidades", "Mobiliario de la suite"],
  },
  {
    id: "seed-prop-manuel-antonio-view-house", host: "pacifico", type: "VACATION_RENTAL", deposit: 400,
    name: "Casa mirador en Manuel Antonio", address: "Quepos, Manuel Antonio",
    summary: "Casa moderna en la colina con vista panorámica al parque nacional y al océano. 3 habitaciones, piscina privada y perezosos visitando el jardín.",
    photoId: "photo-1600596542815-ffad4c1539a9", coveredConcepts: ["Mobiliario", "Piscina", "Electrodomésticos", "Jardín"],
  },
  {
    id: "seed-prop-arenal-volcano-lodge", host: "volcan", type: "HOTEL", deposit: 120,
    name: "Lodge con vista al Volcán Arenal", address: "La Fortuna, Alajuela",
    summary: "Bungalows con vista directa al volcán, aguas termales privadas y desayuno típico costarricense. Perfecto para combinar aventura y descanso.",
    photoId: "photo-1582719508461-905c673771fd", coveredConcepts: ["Amenidades", "Minibar", "Toallas y batas"],
  },
  {
    id: "seed-prop-monteverde-cloud-cabin", host: "volcan", type: "AIRBNB", deposit: 150,
    name: "Cabaña en el bosque nuboso", address: "Monteverde, Puntarenas",
    summary: "Cabaña acogedora con chimenea y ventanales hacia el bosque nuboso. Cerca de los puentes colgantes y reservas biológicas. Noches frescas garantizadas.",
    photoId: "photo-1449158743715-0a90ebb6d2d8", coveredConcepts: ["Mobiliario", "Chimenea", "Ropa de cama"],
  },
  {
    id: "seed-prop-escazu-modern-apartment", host: "volcan", type: "AIRBNB", deposit: 250,
    name: "Apartamento moderno en Escazú", address: "Escazú, San José",
    summary: "Apartamento de 2 habitaciones en torre con gimnasio y piscina. A pasos de restaurantes y centros comerciales; ideal para estadías de trabajo en el Valle Central.",
    photoId: "photo-1522708323590-d24dbb6b0267", coveredConcepts: ["Mobiliario", "Electrodomésticos", "Smart TV"],
  },
  {
    id: "seed-prop-puerto-viejo-beach-bungalow", host: "caribe", type: "AIRBNB", deposit: 160,
    name: "Bungalow caribeño en Puerto Viejo", address: "Puerto Viejo, Limón",
    summary: "Bungalow colorido a pasos de Playa Cocles, con hamacas y bicicletas incluidas. Vive el ritmo del Caribe sur: calipso, cacao y arrecifes.",
    photoId: "photo-1499793983690-e29da59ef1c2", coveredConcepts: ["Mobiliario", "Bicicletas", "Hamacas"],
  },
  {
    id: "seed-prop-cahuita-eco-hotel", host: "caribe", type: "HOTEL", deposit: 100,
    name: "Eco hotel frente al Parque Cahuita", address: "Cahuita, Limón",
    summary: "Habitaciones sostenibles con energía solar a la entrada del Parque Nacional Cahuita. Snorkel en el arrecife y desayuno con frutas locales.",
    photoId: "photo-1571896349842-33c89424de2d", coveredConcepts: ["Amenidades", "Equipo de snorkel", "Mobiliario"],
  },
  {
    id: "seed-prop-uvita-whale-house", host: "caribe", type: "VACATION_RENTAL", deposit: 350,
    name: "Casa Ballena en Uvita", address: "Uvita, Bahía Ballena",
    summary: "Casa de lujo con vista a la Cola de Ballena. 4 habitaciones, piscina, rancho BBQ y temporada de avistamiento de ballenas desde la terraza.",
    photoId: "photo-1600585154340-be6161a56a0c", coveredConcepts: ["Mobiliario", "Piscina", "Rancho BBQ", "Electrodomésticos"],
  },
  {
    id: "seed-prop-jaco-beachfront-condo", host: "caribe", type: "VACATION_RENTAL", deposit: 300,
    name: "Condo frente al mar en Jacó", address: "Jacó, Puntarenas",
    summary: "Condominio de 2 habitaciones directo sobre la arena, con piscina compartida y seguridad 24/7. A 90 minutos del aeropuerto internacional.",
    photoId: "photo-1512917774080-9991f1c4c750", coveredConcepts: ["Mobiliario", "Electrodomésticos", "Ropa de cama"],
  },
];

// Extra interior/exterior shots used to build each listing's gallery (same approach as the Propio CR demo seed).
const GALLERY_POOL = [
  "photo-1600607687920-4e2a09cf159d", "photo-1600047509807-ba8f99d2cdde", "photo-1600585154526-990dced4db0d",
  "photo-1600566753190-17f0baa2a6c3", "photo-1600566753086-00f18fb6b3ea", "photo-1605276374104-dee2a0ed3cd6",
  "photo-1540541338287-41700207dee6", "photo-1505693416388-ac5ce068fe85", "photo-1502672260266-1c1ef2d93688",
  "photo-1586105251261-72a756497a11", "photo-1542314831-068cd1dbfeeb", "photo-1520250497591-112f2f40a3f4",
  "photo-1501117716987-c8c394bb29df", "photo-1564013799919-ab600027ffc6", "photo-1600607687939-ce8a6c25118c",
  "photo-1580587771525-78b9dba3b914",
];

/** Cover first, then 4 pool photos rotated by index so neighbouring listings don't share the same set. */
function galleryFor(coverId: string, index: number): string[] {
  const others = GALLERY_POOL.filter((id) => id !== coverId);
  const start = (index * 3) % others.length;
  return [coverId, ...others.slice(start), ...others.slice(0, start)].slice(0, 5).map(photo);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const listedDaysAgo = [1, 3, 5, 9, 2, 14, 0, 6, 21, 11, 4, 8];

async function main() {
  const hostIds = new Map<string, string>();
  for (const host of HOSTS) {
    const user = await prisma.user.upsert({
      where: { email: host.email },
      update: { name: host.name, role: "HOST" },
      create: { email: host.email, name: host.name, role: "HOST", emailVerifiedAt: new Date() },
    });
    hostIds.set(host.key, user.id);
  }

  for (const [index, p] of PROPERTIES.entries()) {
    const data = {
      hostId: hostIds.get(p.host)!,
      name: p.name,
      type: p.type,
      address: p.address,
      countryCode: "CR",
      currency: "USDC",
      defaultDepositAmount: p.deposit,
      reviewWindowHours: getDefaultReviewWindowHours(p.type),
      isActive: true,
      isPublic: true,
      description: serializePropertyDescription({
        summary: p.summary, photoUrl: photo(p.photoId), galleryPhotos: galleryFor(p.photoId, index), coveredConcepts: p.coveredConcepts,
      }),
    };
    const createdAt = new Date(Date.now() - listedDaysAgo[index % listedDaysAgo.length] * DAY_MS);
    await prisma.property.upsert({ where: { id: p.id }, update: data, create: { id: p.id, ...data, createdAt } });
  }

  console.log(`Seeded ${HOSTS.length} hosts and ${PROPERTIES.length} public properties.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
