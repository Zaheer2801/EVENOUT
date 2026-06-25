/**
 * Database seed: creates default categories and a demo user.
 * Run: npm run db:seed
 */

import { PrismaClient } from "@prisma/client";
import { CATEGORIES } from "../src/lib/categories";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding categories…");

  // Upsert top-level categories first, then sub-categories
  const topLevel = CATEGORIES.filter((c) => !c.parentSlug);
  const subLevel = CATEGORIES.filter((c) => c.parentSlug);

  for (const cat of topLevel) {
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, icon: cat.icon, color: cat.color },
      create: { slug: cat.slug, name: cat.name, icon: cat.icon, color: cat.color },
    });
  }

  for (const cat of subLevel) {
    const parent = await prisma.category.findUnique({ where: { slug: cat.parentSlug! } });
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, icon: cat.icon, color: cat.color, parentId: parent?.id },
      create: {
        slug: cat.slug,
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        parentId: parent?.id,
      },
    });
  }

  console.log(`✅ Seeded ${CATEGORIES.length} categories`);

  // Demo user (for local dev)
  const email = "demo@evenout.app";
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    const passwordHash = await bcrypt.hash("password123", 12);
    const user = await prisma.user.create({
      data: {
        email,
        name: "Demo User",
        passwordHash,
      },
    });

    // Demo group
    const group = await prisma.group.create({
      data: {
        name: "Apartment",
        description: "Shared apartment expenses",
        emoji: "🏠",
        currency: "USD",
        members: {
          create: { userId: user.id, role: "ADMIN" },
        },
      },
    });

    // Demo recurring expense
    await prisma.recurringExpense.create({
      data: {
        groupId: group.id,
        name: "Rent",
        amountCents: 180000,
        frequency: "MONTHLY",
        startDate: new Date("2024-01-01"),
        nextDueDate: new Date("2024-02-01"),
        splitType: "EQUAL",
        categoryId: (await prisma.category.findUnique({ where: { slug: "rent" } }))?.id,
      },
    });

    console.log(`✅ Created demo user: ${email} / password123`);
    console.log(`✅ Created demo group: "${group.name}"`);
  } else {
    console.log("ℹ️  Demo user already exists, skipping.");
  }

  console.log("🌱 Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
