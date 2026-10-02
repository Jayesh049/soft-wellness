/**
 * Upsert 3 synthetic Soft Wellness platform doctors (PlatformUser + PlatformDoctor).
 * Used so Appointments / Care Team doctor lists load from the DB — not UI hardcoding.
 *
 * Run: npm run db:seed-platform-doctors
 *
 * Local dev databases only. The password comes from PLATFORM_SEED_DOCTOR_PASSWORD
 * (required, no default) and is applied to new and existing seed accounts. Login emails:
 *   dr.ananya@softwellness.test
 *   dr.vikram@softwellness.test
 *   dr.meera@softwellness.test
 */
import "./load-env-override.mjs";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";

const SALT_ROUNDS = 10;

/** Minutes from midnight — Mon–Sat office hours (matches API ensureDoctorAvailability). */
const DEFAULT_SLOT_STARTS = [540, 570, 600, 630, 660, 690, 720, 810, 840, 900, 930, 960, 990, 1020, 1050];

type SeedDoctor = {
  email: string;
  name: string;
  specialty: string;
  regNo: string;
  hospital: string;
  experience: number;
  bio: string;
  fee: number;
  rating: number;
};

const DOCTORS: SeedDoctor[] = [
  {
    email: "dr.ananya@softwellness.test",
    name: "Dr. Ananya Sharma",
    specialty: "General Physician",
    regNo: "MCI-SW-1001",
    hospital: "Soft Wellness Clinic",
    experience: 12,
    bio: "Preventive care, lifestyle medicine, and calm follow-ups for everyday wellness.",
    fee: 800,
    rating: 4.9,
  },
  {
    email: "dr.vikram@softwellness.test",
    name: "Dr. Vikram Patel",
    specialty: "Cardiology",
    regNo: "MCI-SW-1002",
    hospital: "Heart & Wellness Centre",
    experience: 18,
    bio: "Preventive cardiology, blood-pressure coaching, and post-lab consults.",
    fee: 1200,
    rating: 4.8,
  },
  {
    email: "dr.meera@softwellness.test",
    name: "Dr. Meera Iyer",
    specialty: "Endocrinology",
    regNo: "MCI-SW-1003",
    hospital: "Metabolic Care Hospital",
    experience: 15,
    bio: "Diabetes, thyroid, and metabolic syndrome — clear plans, no jargon.",
    fee: 1000,
    rating: 4.7,
  },
];

async function ensureOfficeHours(doctorRowId: string) {
  const existing = await prisma.doctorAvailability.count({ where: { doctorId: doctorRowId } });
  if (existing > 0) return existing;
  const rows = [];
  for (let weekday = 1; weekday <= 6; weekday++) {
    for (const startMin of DEFAULT_SLOT_STARTS) {
      rows.push({ doctorId: doctorRowId, weekday, startMin, endMin: startMin + 30 });
    }
  }
  const created = await prisma.doctorAvailability.createMany({ data: rows, skipDuplicates: true });
  return created.count;
}

async function upsertDoctor(doc: SeedDoctor, passwordHash: string) {
  const existing = await prisma.platformUser.findUnique({
    where: { email: doc.email },
    include: { doctor: true },
  });

  if (existing) {
    await prisma.platformUser.update({
      where: { id: existing.id },
      data: {
        name: doc.name,
        role: "DOCTOR",
        passwordHash,
        passwordSet: true,
        doctor: existing.doctor
          ? {
              update: {
                specialty: doc.specialty,
                regNo: doc.regNo,
                hospital: doc.hospital,
                experience: doc.experience,
                bio: doc.bio,
                fee: doc.fee,
                rating: doc.rating,
                verified: true,
                status: "ONLINE",
              },
            }
          : {
              create: {
                specialty: doc.specialty,
                regNo: doc.regNo,
                hospital: doc.hospital,
                experience: doc.experience,
                bio: doc.bio,
                fee: doc.fee,
                rating: doc.rating,
                verified: true,
                status: "ONLINE",
              },
            },
      },
    });
    const refreshed = await prisma.platformDoctor.findUnique({ where: { userId: existing.id } });
    if (refreshed) await ensureOfficeHours(refreshed.id);
    return { email: doc.email, action: "updated" as const };
  }

  const created = await prisma.platformUser.create({
    data: {
      email: doc.email,
      passwordHash,
      passwordSet: true,
      name: doc.name,
      role: "DOCTOR",
      doctor: {
        create: {
          specialty: doc.specialty,
          regNo: doc.regNo,
          hospital: doc.hospital,
          experience: doc.experience,
          bio: doc.bio,
          fee: doc.fee,
          rating: doc.rating,
          verified: true,
          status: "ONLINE",
        },
      },
    },
    include: { doctor: true },
  });
  if (created.doctor) await ensureOfficeHours(created.doctor.id);
  return { email: doc.email, action: "created" as const };
}

/**
 * Verified doctor accounts with a shared password must never be created on a
 * shared or hosted database, so only a database on this machine is accepted.
 */
function assertDevDatabase() {
  let host = "";
  try {
    host = new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    /* unparseable or missing URL is rejected below */
  }
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  if (process.env.NODE_ENV === "production" || process.env.USE_PRODUCTION_DB === "1" || !local) {
    throw new Error(
      "seed-platform-doctors only runs against a database on this machine (USE_PRODUCTION_DB=0 and a localhost DATABASE_URL_DEV)."
    );
  }
}

async function main() {
  assertDevDatabase();
  const password = (process.env.PLATFORM_SEED_DOCTOR_PASSWORD ?? "").trim();
  if (password.length < 8) {
    throw new Error("Set PLATFORM_SEED_DOCTOR_PASSWORD (at least 8 characters) before seeding doctors.");
  }
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  process.stdout.write(`[seed-platform-doctors] Upserting ${DOCTORS.length} doctors…\n`);
  for (const doc of DOCTORS) {
    const result = await upsertDoctor(doc, passwordHash);
    process.stdout.write(`  ${result.action}: ${result.email} (${doc.name})\n`);
  }
  process.stdout.write(
    `[seed-platform-doctors] Done. All three accounts now use the password from PLATFORM_SEED_DOCTOR_PASSWORD.\n`
  );
}

main()
  .catch((e) => {
    process.stderr.write(`[seed-platform-doctors] ERROR: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
