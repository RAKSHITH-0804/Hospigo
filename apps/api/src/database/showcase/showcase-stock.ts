import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../generated/prisma';
import { PINNED_CODES } from './showcase-data';

type Tokens = {
  signHospitalAccess: (c: { tenantId: string; userId: string; branchId: string }) => string;
};
export type StockSetup = {
  tenantId: string;
  mainBranchId: string;
  hospital: {
    name: string;
    moduleCodes: string[];
    suppliers: Array<{ code: string }>;
    pharmacyPeople: Array<{ role: string }>;
  };
};

/** The hospital day (YYYY-MM-DD, India) `daysAgo` days back; the showcase hospitals are all in India. */
function dayText(daysAgo: number, from = new Date()): string {
  const moved = new Date(from.getTime() - daysAgo * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(moved);
}

/** MM/YYYY of the month `months` from now (the form the receive screen accepts). */
function monthText(months: number, from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth() + months, 1);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/**
 * Stock for the pharmacy of a showcase hospital, made through the real route (the same one the Receive goods
 * screen uses), so the Stock tab shows a believable shelf: most medicines well stocked, a few low, a few
 * expiring soon, goods from every supplier on supplier invoices of the last weeks. Runs once per hospital
 * (skipped when receipts exist) and repeats safely: every request has a fixed key.
 */
export async function seedShowcaseStock(
  app: INestApplication,
  tokens: Tokens,
  prisma: PrismaClient,
  setups: StockSetup[],
): Promise<void> {
  for (const s of setups) {
    if (!s.hospital.moduleCodes.includes('PHARMACY') || s.hospital.suppliers.length === 0) {
      continue;
    }
    if ((await prisma.pharmacyGoodsReceipt.count({ where: { tenantId: s.tenantId } })) > 0) {
      console.log(`${s.hospital.name}: stock already has receipts, skipped.`);
      continue;
    }
    // the PharmacyAdmin is numbered like showcase.ts numbers the Pharmacy people (PA + position in the list)
    const position = s.hospital.pharmacyPeople.findIndex((p) => p.role === 'PHARMACY_ADMIN');
    const admin =
      position < 0
        ? null
        : await prisma.user.findFirst({
            where: { tenantId: s.tenantId, code: `PA${String(position + 1).padStart(3, '0')}` },
          });
    if (!admin) {
      continue;
    }
    const supplierRows = await prisma.pharmacySupplier.findMany({
      where: { tenantId: s.tenantId, active: true },
      orderBy: { code: 'asc' },
    });
    const medicines = await prisma.medicine.findMany({
      where: { tenantId: s.tenantId, active: true },
      orderBy: { code: 'asc' },
    });
    const token = tokens.signHospitalAccess({
      tenantId: s.tenantId,
      userId: admin.id,
      branchId: s.mainBranchId,
    });

    // 8 supplier invoices, each with a handful of medicines (every medicine appears once)
    const invoices = 8;
    const failures: string[] = [];
    let received = 0;
    for (let n = 0; n < invoices; n += 1) {
      const mine = medicines.filter((_, i) => i % invoices === n);
      if (mine.length === 0) continue;
      const lines = mine.map((medicine, k) => {
        const global = n + k * invoices;
        const costPaise = 1_200 + ((global * 757) % 8_800); // per pack
        // a few medicines are nearly out and a few expire within two months (never the medicines of the pinned prescription)
        const lowStock = global % 9 === 4 && !PINNED_CODES.has(medicine.code);
        const soon = global % 11 === 6 && !PINNED_CODES.has(medicine.code);
        return {
          medicineId: medicine.id,
          batchNumber: `${String.fromCharCode(65 + (global % 6))}${25 + (global % 3)}${String(100 + global)}`,
          expiry: soon ? monthText(1 + (global % 2)) : monthText(9 + ((global * 5) % 22)),
          enteredUnit: 'PACK',
          enteredQuantity: lowStock ? 1 + (global % 2) : 12 + ((global * 7) % 40),
          freeQuantity: global % 7 === 0 ? 2 : 0,
          enteredPricePaise: costPaise,
          mrpPerPackPaise: Math.round((costPaise * 1.3) / 5) * 5,
        };
      });
      const supplier = supplierRows[n % supplierRows.length]!;
      const res = await request(app.getHttpServer())
        .post('/pharmacy/stock/receipts')
        .set('Authorization', `Bearer ${token}`)
        .send({
          supplierId: supplier.id,
          supplierInvoiceNo: `${supplier.code}/INV/${String(2400 + n * 17)}`,
          receivedDate: dayText(40 - n * 5),
          idempotencyKey: `showcase-stock-${s.tenantId}-${n}`,
          lines,
        });
      if (res.status === 201 || res.status === 200) {
        received += 1;
      } else {
        failures.push(`invoice ${n}: ${res.status} ${res.text.slice(0, 160)}`);
      }
    }
    console.log(`${s.hospital.name}: ${received} goods receipts made.`);
    if (failures.length > 0) {
      throw new Error(`Showcase stock failed: ${failures.join(' | ')}`);
    }
  }
}
