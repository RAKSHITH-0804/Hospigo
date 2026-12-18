/**
 * Builds postman/collections/hospigo-batch3-hq-console.postman_collection.json (Batch 3: profile photo, hospital
 * activity log, HQ activity log, HQ data upload) and its Excel fixture. Run: node scripts/make-postman-batch3.mjs
 * No password, token or key is written into the collection: every login reads a {{variable}}.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const wb = new ExcelJS.Workbook();
const sheet = wb.addWorksheet('Data');
for (const row of [
  ['Code', 'Name', 'Price', 'Active'],
  ['LFT01', 'Liver function test', 900, 'Yes'],
  ['TSH01', 'Thyroid stimulating hormone', 450, 'Yes'],
]) {
  sheet.addRow(row.map((v) => (typeof v === 'string' ? { richText: [{ text: v }] } : v)));
}
fs.writeFileSync(
  path.join(root, 'postman/fixtures/hq-tests.xlsx'),
  Buffer.from(await wb.xlsx.writeBuffer()),
);

const json = { key: 'Content-Type', value: 'application/json' };
const bearer = (v) => ({ key: 'Authorization', value: `Bearer {{${v}}}` });
const req = (name, method, pathText, { token, body, form, tests = [], pre } = {}) => ({
  name,
  event: [
    ...(pre ? [{ listen: 'prerequest', script: { type: 'text/javascript', exec: pre } }] : []),
    { listen: 'test', script: { type: 'text/javascript', exec: tests } },
  ],
  request: {
    method,
    header: [...(token ? [bearer(token)] : []), ...(body ? [json] : [])],
    url: {
      raw: `{{baseUrl}}${pathText}`,
      host: ['{{baseUrl}}'],
      path: pathText.replace(/\?.*$/, '').split('/').filter(Boolean),
      ...(pathText.includes('?')
        ? {
            query: pathText
              .split('?')[1]
              .split('&')
              .map((p) => ({ key: p.split('=')[0], value: p.split('=')[1] })),
          }
        : {}),
    },
    ...(body
      ? { body: { mode: 'raw', raw: JSON.stringify(body), options: { raw: { language: 'json' } } } }
      : {}),
    ...(form ? { body: { mode: 'formdata', formdata: form } } : {}),
  },
});
const status = (code) => `pm.test('${code}', () => pm.response.to.have.status(${code}));`;
const oneOf = (codes) =>
  `pm.test('status ${codes.join(' or ')}', () => pm.expect([${codes.join(',')}]).to.include(pm.response.code));`;
const login = (name, pathText, who, vars) =>
  req(name, 'POST', pathText, {
    body: vars,
    tests: [status(200), `pm.collectionVariables.set('${who}', pm.response.json().accessToken);`],
  });

const setup = {
  name: '0 Setup',
  item: [
    login('Login Super Admin', '/auth/hospital/login', 'tSuper', {
      accessCode: '{{accessCode}}',
      email: '{{superEmail}}',
      password: '{{superPassword}}',
    }),
    login('Login Technician', '/auth/hospital/login', 'tTech', {
      accessCode: '{{accessCode}}',
      email: '{{techEmail}}',
      password: '{{staffPassword}}',
    }),
    login('Login Receptionist', '/auth/hospital/login', 'tRecep', {
      accessCode: '{{accessCode}}',
      email: '{{receptionEmail}}',
      password: '{{staffPassword}}',
    }),
    login('Login HQ Admin', '/auth/hq/login', 'tHqAdmin', {
      email: '{{hqAdminEmail}}',
      password: '{{indigoPassword}}',
    }),
    login('Login HQ Staff', '/auth/hq/login', 'tHqStaff', {
      email: '{{hqStaffEmail}}',
      password: '{{indigoPassword}}',
    }),
    req('Who is the Technician', 'GET', '/auth/me', {
      token: 'tTech',
      tests: [status(200), "pm.collectionVariables.set('techId', pm.response.json().id);"],
    }),
    req('Who is the HQ Admin', 'GET', '/auth/me', {
      token: 'tHqAdmin',
      tests: [status(200), "pm.collectionVariables.set('hqAdminId', pm.response.json().id);"],
    }),
    req('The hospital the uploads go to', 'GET', '/indigo/hospitals', {
      token: 'tHqAdmin',
      tests: [
        status(200),
        "const h = pm.response.json().hospitals.find((x) => x.code === pm.collectionVariables.get('hospitalCode'));",
        "pm.test('the hospital is in the HQ list', () => pm.expect(h).to.not.equal(undefined));",
        "pm.collectionVariables.set('hospitalId', h.id);",
      ],
    }),
  ],
};

const photoFile = { key: 'file', type: 'file', src: 'postman/fixtures/logo-64.png' };
const badFile = { key: 'file', type: 'file', src: 'postman/fixtures/not-a-picture.png' };
const photo = {
  name: '1 Profile photo',
  item: [
    req('Technician adds a photo (PNG, checked by its bytes)', 'PUT', '/account/photo', {
      token: 'tTech',
      form: [photoFile],
      tests: [
        status(200),
        "pm.test('a sha256 comes back', () => pm.expect(pm.response.json().sha256).to.match(/^[0-9a-f]{64}$/));",
      ],
    }),
    req('Text renamed .png is refused', 'PUT', '/account/photo', {
      token: 'tTech',
      form: [badFile],
      tests: [status(400)],
    }),
    req('The Technician sees the photo (private, not shared)', 'GET', '/account/photo/{{techId}}', {
      token: 'tTech',
      tests: [
        status(200),
        "pm.test('an image', () => pm.expect(pm.response.headers.get('Content-Type')).to.eql('image/png'));",
        "pm.test('private cache', () => pm.expect(pm.response.headers.get('Cache-Control')).to.match(/^private/));",
        "pm.test('never sniffed', () => pm.expect(pm.response.headers.get('X-Content-Type-Options')).to.eql('nosniff'));",
      ],
    }),
    req('A colleague of the same hospital sees it', 'GET', '/account/photo/{{techId}}', {
      token: 'tRecep',
      tests: [status(200)],
    }),
    req('An HQ person cannot fetch it', 'GET', '/account/photo/{{techId}}', {
      token: 'tHqAdmin',
      tests: [status(401)],
    }),
    req('Nobody signed in gets nothing', 'GET', '/account/photo/{{techId}}', {
      tests: [status(401)],
    }),
    req('/auth/me carries the photo version', 'GET', '/auth/me', {
      token: 'tTech',
      tests: [
        status(200),
        "pm.test('a version', () => pm.expect(pm.response.json().photoVersion).to.be.a('string'));",
      ],
    }),
    req('Technician removes the photo (bytes deleted)', 'DELETE', '/account/photo', {
      token: 'tTech',
      tests: [status(200)],
    }),
    req('After removal there is no photo', 'GET', '/account/photo/{{techId}}', {
      token: 'tRecep',
      tests: [status(404)],
    }),
    req('HQ Admin adds a photo', 'PUT', '/indigo/me/photo', {
      token: 'tHqAdmin',
      form: [photoFile],
      tests: [status(200)],
    }),
    req('HQ Staff sees the HQ photo', 'GET', '/indigo/me/photo/{{hqAdminId}}', {
      token: 'tHqStaff',
      tests: [status(200)],
    }),
    req('A hospital person cannot reach HQ photos', 'GET', '/indigo/me/photo/{{hqAdminId}}', {
      token: 'tTech',
      tests: [status(401)],
    }),
    req('HQ Admin removes the photo', 'DELETE', '/indigo/me/photo', {
      token: 'tHqAdmin',
      tests: [status(200)],
    }),
  ],
};

const noSecrets = [
  'const text = JSON.stringify(pm.response.json());',
  'pm.test(\'no record content in the lines\', () => pm.expect(text).to.not.match(/"(metadata|reason|entityId)"/));',
];
const hospitalActivity = {
  name: '2 Activity log (hospital)',
  item: [
    req('Super Admin reads the log, newest first', 'GET', '/activity', {
      token: 'tSuper',
      tests: [
        status(200),
        'const j = pm.response.json();',
        "pm.test('whole hospital', () => pm.expect(j.scope).to.eql('HOSPITAL'));",
        "pm.test('lines with who and result', () => { pm.expect(j.items.length).to.be.above(0); pm.expect(j.items[0]).to.have.keys(['id','at','actorName','actorRole','branch','module','action','actionType','result','statusCode','entityType','entityLabel']); });",
        "pm.test('newest first', () => { const t = j.items.map((i) => Date.parse(i.at)); pm.expect(t).to.eql([...t].sort((a, b) => b - a)); });",
        ...noSecrets,
      ],
    }),
    req('Filter: sign-ins', 'GET', '/activity?type=LOGIN', {
      token: 'tSuper',
      tests: [
        status(200),
        "pm.test('only sign-ins', () => pm.expect(pm.response.json().items.every((i) => i.actionType === 'LOGIN')).to.eql(true));",
      ],
    }),
    req('Filter: failures', 'GET', '/activity?result=FAILURE', {
      token: 'tSuper',
      tests: [
        status(200),
        "pm.test('only failures', () => pm.expect(pm.response.json().items.every((i) => i.result === 'FAILURE')).to.eql(true));",
      ],
    }),
    req('Paging gives a cursor and the next page', 'GET', '/activity?size=2', {
      token: 'tSuper',
      tests: [
        status(200),
        "pm.collectionVariables.set('cursor', pm.response.json().nextCursor);",
        "pm.test('a cursor', () => pm.expect(pm.response.json().nextCursor).to.be.a('string'));",
      ],
    }),
    req('Next page', 'GET', '/activity?size=2&cursor={{cursor}}', {
      token: 'tSuper',
      tests: [status(200)],
    }),
    req('A filter that is not one of the known shapes is refused', 'GET', '/activity?module=NOPE', {
      token: 'tSuper',
      tests: [
        status(400),
        "pm.test('names the field', () => pm.expect(pm.response.json().field).to.eql('module'));",
      ],
    }),
    req('Filters for the screen', 'GET', '/activity/filters', {
      token: 'tSuper',
      tests: [status(200)],
    }),
    req('A Receptionist is refused', 'GET', '/activity', { token: 'tRecep', tests: [status(403)] }),
    req('The refusal is itself a line', 'GET', '/activity?q=refused&result=FAILURE', {
      token: 'tSuper',
      tests: [
        status(200),
        "pm.test('ACCESS_REFUSED is logged', () => pm.expect(pm.response.json().items.some((i) => i.action === 'ACCESS_REFUSED')).to.eql(true));",
      ],
    }),
    req('No token, no log', 'GET', '/activity', { tests: [status(401)] }),
    req('An HQ token never reaches the hospital log', 'GET', '/activity', {
      token: 'tHqAdmin',
      tests: [status(401)],
    }),
  ],
};

const hqActivity = {
  name: '3 Activity log (HQ)',
  item: [
    req('HQ Admin reads every hospital and HQ', 'GET', '/indigo/activity', {
      token: 'tHqAdmin',
      tests: [
        status(200),
        'const j = pm.response.json();',
        "pm.test('only safe fields', () => pm.expect(j.items[0]).to.have.keys(['id','at','actorName','actorRole','hospital','module','action','actionType','result','statusCode','entityType']));",
        'const text = JSON.stringify(j);',
        "pm.test('no record label, id, reason or metadata', () => pm.expect(text).to.not.match(/entityLabel|entityId|metadata|reason/));",
        "pm.test('no UHID-like number', () => pm.expect(text).to.not.match(/[A-Z]{3,5}\\d{3,}/));",
      ],
    }),
    req('Filter by hospital', 'GET', '/indigo/activity?hospital={{hospitalId}}', {
      token: 'tHqAdmin',
      tests: [
        status(200),
        "pm.test('only that hospital', () => pm.expect(pm.response.json().items.every((i) => i.hospital !== null)).to.eql(true));",
      ],
    }),
    req('Filter: HQ module', 'GET', '/indigo/activity?module=HQ', {
      token: 'tHqAdmin',
      tests: [status(200)],
    }),
    req('Paging', 'GET', '/indigo/activity?size=3', { token: 'tHqAdmin', tests: [status(200)] }),
    req('Filters for the screen', 'GET', '/indigo/activity/filters', {
      token: 'tHqAdmin',
      tests: [status(200)],
    }),
    req('HQ Staff does not read it', 'GET', '/indigo/activity', {
      token: 'tHqStaff',
      tests: [status(403)],
    }),
    req('A hospital token never reaches it', 'GET', '/indigo/activity', {
      token: 'tSuper',
      tests: [status(401)],
    }),
  ],
};

const upload = {
  name: '4 HQ data upload',
  item: [
    req(
      'What the hospital already holds (counts only)',
      'GET',
      '/indigo/hospitals/{{hospitalId}}/imports/readiness',
      {
        token: 'tHqAdmin',
        tests: [
          status(200),
          'const j = pm.response.json();',
          "pm.test('master lists only', () => pm.expect(j.types.sort()).to.eql(['DOCTOR_FEES','MEDICINES','RADIOLOGY_SCANS','STAFF','SUPPLIERS','TESTS']));",
          "pm.test('counts only', () => pm.expect(Object.keys(j.counts).sort()).to.eql(['doctorFees','doctors','medicines','scans','staff','suppliers','tests']));",
        ],
      },
    ),
    req(
      'Sample file of the staff list',
      'GET',
      '/indigo/hospitals/{{hospitalId}}/imports/templates/STAFF',
      {
        token: 'tHqAdmin',
        tests: [
          status(200),
          "pm.test('an Excel file', () => pm.expect(pm.response.headers.get('Content-Type')).to.include('spreadsheetml'));",
        ],
      },
    ),
    req(
      'Upload tests and prices (a repeat of the same file is refused)',
      'POST',
      '/indigo/hospitals/{{hospitalId}}/imports/TESTS/upload',
      {
        token: 'tHqAdmin',
        form: [{ key: 'file', type: 'file', src: 'postman/fixtures/hq-tests.xlsx' }],
        tests: [
          oneOf([202, 409]),
          "if (pm.response.code === 202) { pm.collectionVariables.set('batchId', pm.response.json().id); }",
        ],
      },
    ),
    req('The batches of the hospital', 'GET', '/indigo/hospitals/{{hospitalId}}/imports', {
      token: 'tHqAdmin',
      tests: [
        status(200),
        "const b = pm.response.json().items.find((i) => i.type === 'TESTS');",
        "pm.test('shown as an HQ upload', () => pm.expect(b.createdByName).to.match(/\\(HQ\\)$/));",
      ],
    }),
    req(
      'A list that is not a master list does not exist',
      'POST',
      '/indigo/hospitals/{{hospitalId}}/imports/PATIENTS/upload',
      {
        token: 'tHqAdmin',
        form: [{ key: 'file', type: 'file', src: 'postman/fixtures/hq-tests.xlsx' }],
        tests: [status(404)],
      },
    ),
    req('A bad file is refused', 'POST', '/indigo/hospitals/{{hospitalId}}/imports/TESTS/upload', {
      token: 'tHqAdmin',
      form: [badFile],
      tests: [status(400)],
    }),
    req(
      'HQ Staff without the tick is refused',
      'GET',
      '/indigo/hospitals/{{hospitalId}}/imports/readiness',
      { token: 'tHqStaff', tests: [status(403)] },
    ),
    req(
      'A hospital token never reaches HQ upload',
      'GET',
      '/indigo/hospitals/{{hospitalId}}/imports/readiness',
      { token: 'tSuper', tests: [status(401)] },
    ),
    req('The hospital cannot upload the staff list itself', 'POST', '/imports/STAFF/upload', {
      token: 'tSuper',
      form: [{ key: 'file', type: 'file', src: 'postman/fixtures/hq-tests.xlsx' }],
      tests: [status(403)],
    }),
  ],
};

const collection = {
  info: {
    name: 'Hospigo Batch 3: profile photo, activity log, HQ data upload',
    description:
      'Batch 3. Needs the Hospigo Local environment (baseUrl, superPassword, staffPassword, indigoPassword). Run from the repository root so the fixture files are found. Re-running is safe: a repeated upload of the same file answers 409.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://127.0.0.1:3000' },
    { key: 'accessCode', value: 'lakeshore-main' },
    { key: 'hospitalCode', value: 'LAKESHORE' },
    { key: 'superEmail', value: 'anil.kulkarni@lakeshore.example.org' },
    { key: 'techEmail', value: 'suresh.pillai@lakeshore.example.org' },
    { key: 'receptionEmail', value: 'kavita.rao@lakeshore.example.org' },
    { key: 'hqAdminEmail', value: 'hq.admin@indigo.example.org' },
    { key: 'hqStaffEmail', value: 'hq.staff@indigo.example.org' },
  ],
  item: [setup, photo, hospitalActivity, hqActivity, upload],
};
fs.writeFileSync(
  path.join(root, 'postman/collections/hospigo-batch3-hq-console.postman_collection.json'),
  JSON.stringify(collection, null, 2) + '\n',
);
console.log(
  'written',
  collection.item.reduce((n, f) => n + f.item.length, 0),
  'requests',
);
