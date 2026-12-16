import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../generated/prisma';
import { RADIOLOGY_RATE_LIMITS } from '../../modules/radiology-core/radiology.config';
import { CITIES, FIRST_NAMES_F, FIRST_NAMES_M, LAST_NAMES } from './showcase-data';

/**
 * Radiology history for a showcase hospital (development database only, made by npm run dev:reset): scans ordered by the
 * doctors and taken through every step with the application's own HTTP routes, so the bills, receipts, ledger, counts, audit
 * rows and report files are exactly what real use writes. About four weeks of scans: most are reported with a real (tiny)
 * PDF, some wait for the report, and the newest few are still at reception, in the scan room or waiting to be billed.
 * It makes no change to anything but what those routes write.
 */
export type RadiologyHistoryInput = {
  app: INestApplication;
  clock: { set(at: Date): void };
  prisma: PrismaClient;
  tenantId: string;
  branchId: string;
  /** Bearer tokens of the people who do each step (all for the same branch). */
  tokens: {
    reception: string;
    technician: string;
    radiologist: string;
    doctors: Array<{ profileId: string; token: string }>;
  };
  /** The radiologist's name, printed under a report. */
  radiologistName?: string;
  /** How many scan visits to make (the default is a month's worth for a showcase). */
  visits?: number;
  seed: number;
};

const STAGES = ['ORDERED', 'BILLED', 'BILLED', 'IN_PROGRESS', 'DONE', 'REPORTED'] as const;
type Stage = 'ORDERED' | 'BILLED' | 'IN_PROGRESS' | 'DONE' | 'REPORTED';

/** What a radiologist writes for each kind of scan: Findings and Impression, in the words of a real report. */
type ReportText = { findings: string; impression: string };
const REPORT_TEXTS: Record<string, ReportText[]> = {
  XRAY: [
    {
      findings:
        'Both lung fields are clear. The cardiac silhouette is normal in size. The costophrenic angles are sharp. The domes of the diaphragm are normal. The bony thorax and soft tissues are unremarkable.',
      impression: 'Normal chest radiograph.',
    },
    {
      findings:
        'No fracture or dislocation is seen. Joint spaces are preserved. Mild marginal osteophytes are present at the knee. Soft tissues are normal.',
      impression: 'Mild degenerative change of the knee. No bony injury.',
    },
    {
      findings:
        'Bronchovascular markings are mildly prominent in both lower zones. No focal consolidation or pleural effusion. Heart size is within normal limits.',
      impression:
        'Mild bronchial wall thickening, likely inflammatory. Clinical correlation advised.',
    },
  ],
  USG: [
    {
      findings:
        'The liver is normal in size and shows normal echotexture. The gall bladder is well distended with no calculi. The pancreas and spleen are normal. Both kidneys are normal in size and echotexture with no hydronephrosis. The urinary bladder is normal. No free fluid is seen.',
      impression: 'Normal ultrasound of the abdomen and pelvis.',
    },
    {
      findings:
        'The liver is mildly enlarged with increased echogenicity. No focal lesion. The gall bladder, pancreas, spleen and both kidneys are normal. No free fluid.',
      impression: 'Grade I fatty liver. Advised dietary changes and follow-up.',
    },
  ],
  CT: [
    {
      findings:
        'No acute intracranial haemorrhage or mass effect. The ventricles and sulci are normal for age. The grey-white differentiation is preserved. The midline is central. The visualised paranasal sinuses and mastoids are clear.',
      impression: 'No acute intracranial abnormality.',
    },
  ],
  MRI: [
    {
      findings:
        'The brain parenchyma shows normal signal intensity. No focal lesion or restricted diffusion. The ventricles and sulci are normal. The pituitary and the craniovertebral junction are normal. The major intracranial flow voids are preserved.',
      impression: 'Normal MRI of the brain.',
    },
  ],
};

/** A paragraph cut into lines of at most `width` characters (the tiny PDF has no wrapping of its own). */
function wrapLines(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  return line ? [...lines, line] : lines;
}

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
const pick = <T>(rand: () => number, list: readonly T[]): T =>
  list[Math.floor(rand() * list.length)]!;

/** A real, valid one-page PDF with a few lines of text (readable in any PDF viewer). */
export function tinyPdf(lines: string[]): Buffer {
  const esc = (t: string) => t.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?');
  const text = [
    'BT /F1 12 Tf 56 780 Td 16 TL',
    ...lines.map((l) => `(${esc(l)}) Tj T*`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) {
    out += `${String(o).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/**
 * The seed sends many uploads and shares as one person within a few seconds, which the real per-person limit
 * (RADIOLOGY_RATE_LIMITS) would refuse. So only inside this seed process the limits are raised through the keys the
 * guard already reads, and put back afterwards. The limit in the code and for real use is not changed.
 */
const SEED_RATE_LIMIT = '100000';

export async function makeRadiologyHistory(
  input: RadiologyHistoryInput,
): Promise<{ visits: number; reported: number }> {
  const keys: string[] = [
    RADIOLOGY_RATE_LIMITS.upload.env,
    RADIOLOGY_RATE_LIMITS.share.env,
    RADIOLOGY_RATE_LIMITS.export.env,
  ];
  const before = new Map(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) {
    process.env[k] = SEED_RATE_LIMIT;
  }
  try {
    return await buildRadiologyHistory(input);
  } finally {
    for (const [k, v] of before) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

async function buildRadiologyHistory(
  input: RadiologyHistoryInput,
): Promise<{ visits: number; reported: number }> {
  const { prisma, tenantId, branchId, clock, tokens } = input;
  const rand = rng(input.seed);
  const http = () => request(input.app.getHttpServer());
  const call = (method: 'get' | 'post' | 'put', url: string, bearer: string, body?: object) => {
    const r = http()[method](url).set('Authorization', `Bearer ${bearer}`);
    return body ? r.send(body) : r;
  };
  const must = (res: { status: number; body: unknown }, what: string): void => {
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(
        `radiology history: ${what} failed ${res.status} ${JSON.stringify(res.body).slice(0, 240)}`,
      );
    }
  };

  const scans = await prisma.chargeItem.findMany({
    where: { tenantId, category: 'RADIOLOGY', active: true },
    orderBy: [{ code: 'asc' }],
    select: {
      id: true,
      code: true,
      name: true,
      modality: true,
      radiologyProfile: { select: { contrastPossible: true } },
      prices: { orderBy: [{ effectiveFrom: 'desc' }], take: 1, select: { amountPaise: true } },
    },
  });
  const priced = scans.filter((s) => (s.prices[0]?.amountPaise ?? 0) > 0);
  if (priced.length === 0 || tokens.doctors.length === 0) {
    return { visits: 0, reported: 0 };
  }
  const consumables = await prisma.radiologyConsumable.findMany({
    where: { tenantId, branchId, active: true },
    orderBy: [{ code: 'asc' }],
    select: { id: true, kind: true },
  });
  const contrast = consumables.filter((c) => c.kind === 'CONTRAST');
  const film = consumables.filter((c) => c.kind === 'FILM');

  const hospitalName =
    (await prisma.hospital.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name ??
    '';
  const doctorNames = new Map(
    (
      await prisma.doctorProfile.findMany({
        where: { tenantId },
        select: { id: true, user: { select: { displayName: true } } },
      })
    ).map((d) => [d.id, d.user.displayName]),
  );

  const total = input.visits ?? 28;
  const IST_OFFSET_MS = 5.5 * 3600_000;
  const todayIst = new Date(Date.now() + IST_OFFSET_MS);
  todayIst.setUTCHours(0, 0, 0, 0);
  let made = 0;
  let reported = 0;

  for (let i = 0; i < total; i += 1) {
    const back = Math.floor(((total - 1 - i) * 20) / Math.max(total - 1, 1));
    const dayStart = todayIst.getTime() - back * 86400_000 - IST_OFFSET_MS;
    const at = (minutes: number) =>
      new Date(dayStart + (10 * 60 + (i % 6) * 35 + minutes) * 60_000);
    const stage: Stage =
      i >= total - 6
        ? STAGES[i - (total - 6)]!
        : i === total - 8 || i === total - 7
          ? 'DONE'
          : 'REPORTED';
    if (back === 0 && at(0).getTime() > Date.now()) {
      // a scan "in the future" of today: leave it for another day of the history
      continue;
    }
    const scan = priced[i % priced.length]!;
    const second = i % 7 === 3 ? priced[(i + 1) % priced.length] : undefined;
    const chosen = second && second.id !== scan.id ? [scan, second] : [scan];

    // the patient registers, pays the registration at the front desk and meets the doctor
    clock.set(at(0));
    const female = rand() < 0.5;
    const city = pick(rand, CITIES);
    const age = 18 + Math.floor(rand() * 60);
    const created = await call('post', '/patients', tokens.reception, {
      name: `${pick(rand, female ? FIRST_NAMES_F : FIRST_NAMES_M)} ${pick(rand, LAST_NAMES)}`,
      gender: female ? 'F' : 'M',
      dateOfBirth: new Date(Date.now() - age * 365.25 * 86400_000).toISOString().slice(0, 10),
      phone: `${pick(rand, ['9', '8', '7'])}${String(Math.floor(rand() * 1e9)).padStart(9, '0')}`,
      addressStreet: `${1 + Math.floor(rand() * 90)}, ${pick(rand, city.areas)} Main Road`,
      addressArea: pick(rand, city.areas),
      addressCity: city.city,
      addressState: city.state,
      addressPincode: city.pin,
    });
    must(created, 'patient');
    const patientName = created.body.name as string;
    const patientUhid = (created.body.uhid as string | undefined) ?? '';
    const doctor = pick(rand, tokens.doctors);
    const choice = {
      patientId: created.body.id as string,
      doctorProfileId: doctor.profileId,
      visitType: 'NEW',
    };
    const preview = await call('post', '/opd/visits/preview', tokens.reception, choice);
    must(preview, 'visit preview');
    const fee = preview.body.totalPaise as number;
    const visit = await call('post', '/opd/visits', tokens.reception, {
      ...choice,
      idempotencyKey: `SHOWRD-${tenantId.slice(-6)}-${i}-${Math.floor(rand() * 1e6)}`,
      expectedTotalPaise: fee,
      ...(fee > 0 ? { payments: [{ paymentModeCode: 'CASH', amountPaise: fee }] } : {}),
    });
    must(visit, 'visit');
    const visitId = visit.body.id as string;
    clock.set(at(10));
    must(await call('post', `/opd/visits/${visitId}/start`, doctor.token), 'start');
    must(
      await call('put', `/opd/visits/${visitId}/investigations`, doctor.token, {
        chargeItemIds: chosen.map((s) => s.id),
      }),
      'order scans',
    );
    if (stage === 'ORDERED') {
      made += 1;
      continue;
    }

    // the reception bills and takes the payment (one bill and one receipt, the same screen as for lab tests)
    clock.set(at(25));
    const orders = await call('get', `/opd/visits/${visitId}/investigations`, tokens.reception);
    const orderIds = (orders.body.orders as Array<{ id: string; code: string }>)
      .filter((o) => chosen.some((s) => s.code === o.code))
      .map((o) => o.id);
    const due = chosen.reduce((s, c) => s + (c.prices[0]?.amountPaise ?? 0), 0);
    const upi = rand() < 0.4;
    const bill = await call(
      'post',
      `/radiology/investigations/${visitId}/bills`,
      tokens.reception,
      {
        orderIds,
        idempotencyKey: `SHOWRB-${tenantId.slice(-6)}-${i}-${Math.floor(rand() * 1e6)}`,
        expectedTotalPaise: due,
        payments: [
          {
            paymentModeCode: upi ? 'UPI' : 'CASH',
            amountPaise: due,
            ...(upi ? { referenceNo: `UPI${Math.floor(rand() * 9e9) + 1e9}` } : {}),
          },
        ],
      },
    );
    must(bill, 'scan bill');
    const studies = bill.body.scans as Array<{ id: string; code: string }>;
    if (stage === 'BILLED') {
      made += 1;
      continue;
    }

    // the technician takes the scan
    for (const [n, study] of studies.entries()) {
      // the scans of a bill come in the bill's own order: find the scan by its code
      const item = chosen.find((c) => c.code === study.code)!;
      const withContrast = item.radiologyProfile?.contrastPossible === true && contrast.length > 0;
      clock.set(at(45 + n * 20));
      if (withContrast) {
        must(
          await call('post', `/radiology/studies/${study.id}/consent`, tokens.technician, {
            note: 'No allergy to contrast. Kidney function checked.',
          }),
          'consent',
        );
      }
      must(
        await call('post', `/radiology/studies/${study.id}/start`, tokens.technician, {
          contrastUsed: withContrast,
        }),
        'start scan',
      );
      if (stage === 'IN_PROGRESS') {
        continue;
      }
      const usage = [
        ...(withContrast ? [{ consumableId: pick(rand, contrast).id, quantity: 1 }] : []),
        ...(item.modality === 'XRAY' && film.length > 0
          ? [{ consumableId: pick(rand, film).id, quantity: 1 }]
          : []),
      ];
      clock.set(at(60 + n * 20));
      must(
        await call('post', `/radiology/studies/${study.id}/complete`, tokens.technician, {
          contrastUsed: withContrast,
          usage,
        }),
        'finish scan',
      );
    }
    made += 1;
    if (stage !== 'REPORTED') {
      continue;
    }

    // the radiologist reports each scan: half are typed on the website (printed on the hospital letterhead), half are a PDF
    // written elsewhere and uploaded. The patient is told by the automatic send (the hospital's own number, when set up).
    for (const [n, study] of studies.entries()) {
      const item = chosen.find((c) => c.code === study.code)!;
      clock.set(at(120 + n * 15));
      const text = pick(rand, REPORT_TEXTS[item.modality ?? 'XRAY'] ?? REPORT_TEXTS.XRAY!);
      let reportId: string;
      if ((i + n) % 2 === 0) {
        const typed = await call(
          'post',
          `/radiology/studies/${study.id}/report/typed`,
          tokens.radiologist,
          text,
        );
        must(typed, 'typed report');
        reportId = typed.body.report.id as string;
      } else {
        const pdf = tinyPdf([
          hospitalName.toUpperCase(),
          'Department of Radiology',
          '------------------------------------------------------------',
          `Patient: ${patientName}  (${female ? 'Female' : 'Male'}, ${age} years)   UHID: ${patientUhid}`,
          `Referred by: ${doctorNames.get(doctor.profileId) ?? ''}`,
          `Examination: ${item.name}`,
          `Date: ${at(120 + n * 15)
            .toISOString()
            .slice(0, 10)}`,
          '',
          'FINDINGS',
          ...wrapLines(text.findings, 70),
          '',
          'IMPRESSION',
          ...wrapLines(text.impression, 70),
          '',
          `Reported by ${input.radiologistName ?? 'the consultant radiologist'}`,
        ]);
        const up = await http()
          .post(`/radiology/studies/${study.id}/report`)
          .set('Authorization', `Bearer ${tokens.radiologist}`)
          .attach('file', pdf, { filename: 'report.pdf', contentType: 'application/pdf' });
        must(up, 'report upload');
        reportId = up.body.report.id as string;
      }
      reported += 1;
      clock.set(at(150 + n * 15));
      await call('get', `/radiology/reports/${reportId}/file`, doctor.token);
    }
  }
  // Scans raised at the reception WITHOUT a consultation: an emergency walk-in (no doctor; waits at the top of the work list)
  // and a patient who comes on another day with a doctor's referral (scanned and reported).
  const receptionOrders: Array<{ walkIn: boolean; emergency: boolean; reported: boolean }> = [
    { walkIn: true, emergency: true, reported: false },
    { walkIn: false, emergency: false, reported: true },
  ];
  for (const [n, spec] of receptionOrders.entries()) {
    const base = Date.now() - (receptionOrders.length - n) * 50 * 60_000;
    clock.set(new Date(base));
    const female = rand() < 0.5;
    const city = pick(rand, CITIES);
    const age = 25 + Math.floor(rand() * 45);
    const created = await call('post', '/patients', tokens.reception, {
      name: `${pick(rand, female ? FIRST_NAMES_F : FIRST_NAMES_M)} ${pick(rand, LAST_NAMES)}`,
      gender: female ? 'F' : 'M',
      dateOfBirth: new Date(Date.now() - age * 365.25 * 86400_000).toISOString().slice(0, 10),
      phone: `${pick(rand, ['9', '8', '7'])}${String(Math.floor(rand() * 1e9)).padStart(9, '0')}`,
      addressArea: pick(rand, city.areas),
      addressCity: city.city,
      addressState: city.state,
      addressPincode: city.pin,
    });
    must(created, 'reception patient');
    const scan = spec.emergency
      ? (priced.find((p) => p.modality === 'CT') ?? priced[0]!)
      : priced[(n + 1) % priced.length]!;
    const referrer = spec.walkIn ? undefined : pick(rand, tokens.doctors);
    const order = await call('post', '/radiology/orders/reception', tokens.reception, {
      patientId: created.body.id as string,
      chargeItemIds: [scan.id],
      ...(referrer ? { referredByDoctorProfileId: referrer.profileId } : {}),
      emergency: spec.emergency,
      idempotencyKey: `SHOWRO-${tenantId.slice(-6)}-${n}-${Math.floor(rand() * 1e6)}`,
    });
    must(order, 'reception scan order');
    const visitId = order.body.visitId as string;
    clock.set(new Date(base + 5 * 60_000));
    const orders = await call('get', `/opd/visits/${visitId}/investigations`, tokens.reception);
    const due = scan.prices[0]?.amountPaise ?? 0;
    const bill = await call(
      'post',
      `/radiology/investigations/${visitId}/bills`,
      tokens.reception,
      {
        orderIds: (orders.body.orders as Array<{ id: string }>).map((o) => o.id),
        idempotencyKey: `SHOWRR-${tenantId.slice(-6)}-${n}-${Math.floor(rand() * 1e6)}`,
        expectedTotalPaise: due,
        payments: [{ paymentModeCode: 'CASH', amountPaise: due }],
      },
    );
    must(bill, 'reception scan bill');
    made += 1;
    if (!spec.reported) {
      continue;
    }
    const study = (bill.body.scans as Array<{ id: string }>)[0]!;
    const withContrast = scan.radiologyProfile?.contrastPossible === true && contrast.length > 0;
    clock.set(new Date(base + 15 * 60_000));
    if (withContrast) {
      must(
        await call('post', `/radiology/studies/${study.id}/consent`, tokens.technician, {
          note: 'No allergy to contrast. Kidney function checked.',
        }),
        'consent',
      );
    }
    must(
      await call('post', `/radiology/studies/${study.id}/start`, tokens.technician, {
        contrastUsed: withContrast,
      }),
      'start scan',
    );
    clock.set(new Date(base + 30 * 60_000));
    must(
      await call('post', `/radiology/studies/${study.id}/complete`, tokens.technician, {
        contrastUsed: withContrast,
        usage: [
          ...(withContrast ? [{ consumableId: pick(rand, contrast).id, quantity: 1 }] : []),
          ...(scan.modality === 'XRAY' && film.length > 0
            ? [{ consumableId: pick(rand, film).id, quantity: 1 }]
            : []),
        ],
      }),
      'finish scan',
    );
    clock.set(new Date(base + 45 * 60_000));
    must(
      await call(
        'post',
        `/radiology/studies/${study.id}/report/typed`,
        tokens.radiologist,
        pick(rand, REPORT_TEXTS[scan.modality ?? 'XRAY'] ?? REPORT_TEXTS.XRAY!),
      ),
      'typed report',
    );
    reported += 1;
  }
  clock.set(new Date());
  // A patient who is back with a ready report after a consultation (the Report review flow): the newest reported scan of a
  // completed consultation inside the hospital's follow-up days. Only the name and UHID are written (both are made-up
  // names of the history), so a person can search for the patient on the Report review screen.
  const settings = await prisma.opdSettings.findUnique({
    where: { tenantId },
    select: { followUpFreeDays: true },
  });
  const windowDays = Math.max((settings?.followUpFreeDays ?? 7) - 1, 1);
  const reviewable = await prisma.radiologyStudy.findFirst({
    where: {
      tenantId,
      branchId,
      status: 'REPORTED',
      visit: {
        visitType: { in: ['NEW', 'FOLLOW_UP'] },
        status: 'COMPLETED',
        completedAt: { gte: new Date(Date.now() - windowDays * 86400_000) },
      },
    },
    orderBy: [{ reportedAt: 'desc' }],
    select: { patient: { select: { name: true, uhid: true } } },
  });
  if (reviewable) {
    console.log(
      `${hospitalName}: report review: ${reviewable.patient.name} (${reviewable.patient.uhid}) is back with a ready report.`,
    );
  }
  return { visits: made, reported };
}
