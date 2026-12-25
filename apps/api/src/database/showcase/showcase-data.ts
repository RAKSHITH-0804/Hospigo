/**
 * Fictional but realistic data for the showcase hospitals (Step 2.1d). Every name here is invented:
 * the hospitals are not real, the doctors' registration numbers are not real, the phone numbers are
 * made from a fixed pattern and the Aadhaar-style identifiers are never stored. No name contains
 * Mock, Demo, Seed or Test.
 */

export type ShowcaseDoctor = {
  name: string;
  speciality: string;
  qualifications: string;
  department: string;
  /** Fee for a new visit and for a follow-up, in whole rupees. */
  newFee: number;
  followUpFee: number;
};

export type ShowcaseHospital = {
  code: string;
  name: string;
  slug: string;
  /** The header and footer lines of the printouts (fictional) and the colour of the logo mark. */
  contact: { address: string; phone: string; email: string; web: string; footer: string };
  logo: { name: string; colour: [number, number, number]; variant: 'CROSS' | 'HEART' };
  branches: Array<{ code: string; name: string; accessCode: string; isMain: boolean }>;
  superAdmin: string;
  admin: string;
  receptionists: string[];
  nurses: string[];
  doctors: ShowcaseDoctor[];
  /** The modules switched on for every branch (OPD is always among them). */
  moduleCodes: string[];
  /** The Pharmacist and PharmacyAdmin made from the role templates (only where PHARMACY is on). */
  pharmacyPeople: ShowcasePharmacyPerson[];
  /** The Radiology people made from the role templates (only where RADIOLOGY is on). */
  radiologyPeople: ShowcaseRadiologyPerson[];
  suppliers: ShowcaseSupplier[];
  /** The hospital's free follow-up window in days (the starter's default when empty). */
  followUpFreeDays?: number;
};

/** What a medicine master row carries besides its name (Pharmacy P1-1): all invented makers, no real brand owners. */
type MedicineDetail = {
  strength: string | null;
  unit: string;
  unitsPerPack: number;
  manufacturer: string;
  schedule: 'NONE' | 'H';
  reorderLevel: number;
};
const MAKERS = {
  kaveri: 'Kaveri Lifesciences',
  sahyadri: 'Sahyadri Pharma',
  malabar: 'Malabar Remedies',
  deccan: 'Deccan Healthcare',
  narmada: 'Narmada Formulations',
} as const;
const tab = (
  strength: string,
  maker: keyof typeof MAKERS,
  schedule: 'NONE' | 'H' = 'NONE',
  reorderLevel = 100,
): MedicineDetail => ({
  strength,
  unit: 'TABLET',
  unitsPerPack: 10,
  manufacturer: MAKERS[maker],
  schedule,
  reorderLevel,
});
const MEDICINE_DETAILS: Record<string, MedicineDetail> = {
  PARA500: tab('500 mg', 'kaveri', 'NONE', 200),
  DOLO650: tab('650 mg', 'sahyadri', 'NONE', 200),
  AZI500: tab('500 mg', 'deccan', 'H', 60),
  AMOXCLAV: tab('625 mg', 'malabar', 'H', 60),
  CETRIZ10: tab('10 mg', 'narmada', 'NONE', 100),
  PANTO40: tab('40 mg', 'kaveri', 'H', 120),
  ORS: {
    strength: null,
    unit: 'SACHET',
    unitsPerPack: 1,
    manufacturer: MAKERS.narmada,
    schedule: 'NONE',
    reorderLevel: 150,
  },
  METF500: tab('500 mg', 'sahyadri', 'H', 150),
  AMLO5: tab('5 mg', 'deccan', 'H', 150),
  TELMI40: tab('40 mg', 'malabar', 'H', 120),
  ATORVA10: tab('10 mg', 'kaveri', 'H', 120),
  IBU400: tab('400 mg', 'narmada', 'NONE', 100),
  DICLO50: tab('50 mg', 'deccan', 'H', 100),
  CALD3: tab('500 mg and 250 IU', 'sahyadri', 'NONE', 100),
  BCOMP: {
    strength: null,
    unit: 'CAPSULE',
    unitsPerPack: 10,
    manufacturer: MAKERS.malabar,
    schedule: 'NONE',
    reorderLevel: 100,
  },
  ASPIRIN75: tab('75 mg', 'kaveri', 'NONE', 100),
  COUGHSYR: {
    strength: '100 ml',
    unit: 'BOTTLE',
    unitsPerPack: 1,
    manufacturer: MAKERS.narmada,
    schedule: 'NONE',
    reorderLevel: 30,
  },
  SALBUT: {
    strength: '100 mcg per puff, 200 puffs',
    unit: 'PIECE',
    unitsPerPack: 1,
    manufacturer: MAKERS.deccan,
    schedule: 'H',
    reorderLevel: 20,
  },
  MONTEL10: tab('10 mg', 'sahyadri', 'H', 80),
  FOLIC5: tab('5 mg', 'malabar', 'NONE', 100),
  IRON: tab('100 mg iron and 0.5 mg folic acid', 'kaveri', 'NONE', 100),
  OFLOX: {
    strength: '0.3 percent, 5 ml',
    unit: 'BOTTLE',
    unitsPerPack: 1,
    manufacturer: MAKERS.deccan,
    schedule: 'H',
    reorderLevel: 20,
  },
  CARBOXY: {
    strength: '0.5 percent, 10 ml',
    unit: 'BOTTLE',
    unitsPerPack: 1,
    manufacturer: MAKERS.sahyadri,
    schedule: 'NONE',
    reorderLevel: 20,
  },
  NASAL: {
    strength: '0.1 percent, 10 ml',
    unit: 'BOTTLE',
    unitsPerPack: 1,
    manufacturer: MAKERS.narmada,
    schedule: 'NONE',
    reorderLevel: 20,
  },
  CLOBET: {
    strength: '0.05 percent, 20 g',
    unit: 'TUBE',
    unitsPerPack: 1,
    manufacturer: MAKERS.malabar,
    schedule: 'H',
    reorderLevel: 20,
  },
  DOMPER: tab('10 mg', 'kaveri', 'H', 100),
  LOPERA: {
    strength: '2 mg',
    unit: 'CAPSULE',
    unitsPerPack: 10,
    manufacturer: MAKERS.deccan,
    schedule: 'NONE',
    reorderLevel: 60,
  },
  GLIMEP1: tab('1 mg', 'sahyadri', 'H', 100),
  CLOPID75: tab('75 mg', 'malabar', 'H', 100),
  METOP25: tab('25 mg', 'deccan', 'H', 100),
};

/** The suppliers of the Pharmacy of a showcase hospital: invented companies, realistic-looking numbers. */
export type ShowcaseSupplier = {
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  drugLicenceNo: string;
};
export type ShowcaseRadiologyPerson = {
  name: string;
  role: 'RADIOLOGIST' | 'RADIOLOGY_TECHNICIAN' | 'RADIOLOGY_ADMIN';
};
export type ShowcasePharmacyPerson = { name: string; role: 'PHARMACIST' | 'PHARMACY_ADMIN' };

export const NANDAVANA_SUPPLIERS: ShowcaseSupplier[] = [
  {
    code: 'SUP001',
    name: 'Sahyadri Medical Distributors',
    contactPerson: 'Ganesh Hebbar',
    phone: '0836 2301 4455',
    email: 'orders@sahyadri-medical.example.org',
    address: 'Plot 21, APMC Yard, Gokul Road, Hubballi, Karnataka 580030',
    gstin: '29AABCS4521K1Z7',
    drugLicenceNo: 'KA-HBL-20B-114562 / 21B-114563',
  },
  {
    code: 'SUP002',
    name: 'Malnad Pharma Agencies',
    contactPerson: 'Vasudha Bhat',
    phone: '08182 2650 21',
    email: 'sales@malnad-pharma.example.org',
    address: '8, Savalanga Road, Shivamogga, Karnataka 577201',
    gstin: '29AAFCM7712D1ZQ',
    drugLicenceNo: 'KA-SMG-20B-091873 / 21B-091874',
  },
  {
    code: 'SUP003',
    name: 'Deccan Surgical and Pharma Supplies',
    contactPerson: 'Imran Pasha',
    phone: '080 2299 0178',
    email: 'accounts@deccan-surgical.example.org',
    address: '42, 3rd Cross, Chickpet, Bengaluru, Karnataka 560053',
    gstin: '29AAECD3308P1ZK',
    drugLicenceNo: 'KA-BLR-20B-203391 / 21B-203392',
  },
  {
    code: 'SUP004',
    name: 'Kaveri Lifesciences Private Limited',
    contactPerson: 'Divya Raghavan',
    phone: '080 4123 5567',
    email: 'institutional@kaveri-lifesciences.example.org',
    address: '17, Peenya Industrial Area, Phase 2, Bengaluru, Karnataka 560058',
    gstin: '29AABCK9084M1Z2',
    drugLicenceNo: 'KA-MFG-25/2014 / 28D/2014',
  },
  {
    code: 'SUP005',
    name: 'Dharwad Wholesale Drugs',
    contactPerson: 'Mallikarjun Hiremath',
    phone: '0836 2447 802',
    email: 'dwdrugs@dharwad-wholesale.example.org',
    address: '5, Subhash Road, Dharwad, Karnataka 580001',
    gstin: '29ADKPH2276L1ZV',
    drugLicenceNo: 'KA-DWD-20B-077120 / 21B-077121',
  },
];

export const SHOWCASE_HOSPITALS: ShowcaseHospital[] = [
  {
    code: 'NANDAVANA',
    name: 'Nandavana Multispeciality Hospital',
    slug: 'nandavana',
    contact: {
      address: '14, Keshwapur Main Road, Hubballi, Karnataka 580023',
      phone: '0836 2255 0100',
      email: 'care@nandavana-hospital.example',
      web: 'www.nandavana-hospital.example',
      footer:
        'Open 24 hours. Emergency: 0836 2255 0111. Thank you for trusting us with your health.',
    },
    logo: { name: 'Nandavana mark', colour: [14, 116, 144], variant: 'CROSS' },
    branches: [
      { code: 'HUBBALLI', name: 'Hubballi Main', accessCode: 'nandavana-hubballi', isMain: true },
      { code: 'DHARWAD', name: 'Dharwad Clinic', accessCode: 'nandavana-dharwad', isMain: false },
    ],
    moduleCodes: ['OPD', 'IPD', 'LAB', 'RADIOLOGY', 'PHARMACY', 'BILLING'],
    pharmacyPeople: [
      { name: 'Lakshmi Prabhu', role: 'PHARMACIST' },
      { name: 'Mahesh Shetty', role: 'PHARMACY_ADMIN' },
    ],
    radiologyPeople: [
      { name: 'Dr. Anand Joshi', role: 'RADIOLOGIST' },
      { name: 'Ganesh Hiremath', role: 'RADIOLOGY_TECHNICIAN' },
      { name: 'Swati Kulkarni', role: 'RADIOLOGY_ADMIN' },
    ],
    suppliers: NANDAVANA_SUPPLIERS,
    followUpFreeDays: 14,
    superAdmin: 'Ramesh Kulkarni',
    admin: 'Shobha Patil',
    receptionists: ['Anitha Gowda', 'Mohammed Irfan'],
    nurses: ['Sister Mercy Thomas', 'Kavitha Nayak'],
    doctors: [
      {
        name: 'Dr. Vinayak Hegde',
        speciality: 'General Medicine',
        qualifications: 'MBBS, MD (General Medicine)',
        department: 'General Medicine',
        newFee: 500,
        followUpFee: 250,
      },
      {
        name: 'Dr. Meenakshi Iyer',
        speciality: 'Paediatrics',
        qualifications: 'MBBS, DCH, MD (Paediatrics)',
        department: 'Paediatrics',
        newFee: 600,
        followUpFee: 300,
      },
      {
        name: 'Dr. Suresh Naik',
        speciality: 'Orthopaedics',
        qualifications: 'MBBS, MS (Orthopaedics)',
        department: 'Orthopaedics',
        newFee: 700,
        followUpFee: 350,
      },
      {
        name: 'Dr. Farhana Sheikh',
        speciality: 'Gynaecology',
        qualifications: 'MBBS, DGO, MS (OBG)',
        department: 'Gynaecology',
        newFee: 650,
        followUpFee: 300,
      },
      {
        name: 'Dr. Prakash Deshpande',
        speciality: 'ENT',
        qualifications: 'MBBS, MS (ENT)',
        department: 'ENT',
        newFee: 550,
        followUpFee: 275,
      },
    ],
  },
  {
    code: 'SAGARIKA',
    name: 'Sagarika Heart and Eye Centre',
    slug: 'sagarika',
    contact: {
      address: '42, Beach Road, Karwar, Karnataka 581301',
      phone: '08382 226 400',
      email: 'hello@sagarika-centre.example',
      web: 'www.sagarika-centre.example',
      footer: 'Heart and eye care by the sea. Appointments: 08382 226 401.',
    },
    logo: { name: 'Sagarika mark', colour: [153, 27, 27], variant: 'HEART' },
    branches: [
      { code: 'MANGALURU', name: 'Mangaluru Main', accessCode: 'sagarika-mangaluru', isMain: true },
      { code: 'UDUPI', name: 'Udupi Clinic', accessCode: 'sagarika-udupi', isMain: false },
    ],
    superAdmin: 'Lakshmi Prabhu',
    moduleCodes: ['OPD', 'BILLING'],
    pharmacyPeople: [],
    radiologyPeople: [],
    suppliers: [],
    admin: "Joseph D'Souza",
    receptionists: ['Pooja Shetty', 'Abdul Rahim'],
    nurses: ['Sister Reshma Pinto', 'Deepa Bhat'],
    doctors: [
      {
        name: 'Dr. Narayan Rao',
        speciality: 'Cardiology',
        qualifications: 'MBBS, MD, DM (Cardiology)',
        department: 'Cardiology',
        newFee: 900,
        followUpFee: 450,
      },
      {
        name: 'Dr. Sunitha Kamath',
        speciality: 'Ophthalmology',
        qualifications: 'MBBS, MS (Ophthalmology)',
        department: 'Ophthalmology',
        newFee: 600,
        followUpFee: 300,
      },
      {
        name: 'Dr. Anil Menon',
        speciality: 'General Medicine',
        qualifications: 'MBBS, MD (General Medicine)',
        department: 'General Medicine',
        newFee: 500,
        followUpFee: 250,
      },
      {
        name: 'Dr. Rukmini Bhandary',
        speciality: 'Diabetology',
        qualifications: 'MBBS, MD, Diploma in Diabetology',
        department: 'Diabetology',
        newFee: 600,
        followUpFee: 300,
      },
    ],
  },
];

/** Indian first and last names from different regions. */
export const FIRST_NAMES_M = [
  'Praveen',
  'Basavaraj',
  'Mahesh',
  'Ravi',
  'Santosh',
  'Manjunath',
  'Arun',
  'Venkatesh',
  'Karthik',
  'Suresh',
  'Rajesh',
  'Anand',
  'Imran',
  'Faisal',
  'Gopal',
  'Harish',
  'Vikram',
  'Amit',
  'Sandeep',
  'Nikhil',
  'Ganesh',
  'Prasad',
  'Mohan',
  'Satish',
  'Dinesh',
  'Ajay',
  'Rohit',
  'Sanjay',
  'Naveen',
  'Girish',
];
export const FIRST_NAMES_F = [
  'Savitha',
  'Lakshmi',
  'Anjali',
  'Meera',
  'Kavya',
  'Shruti',
  'Pooja',
  'Divya',
  'Sunita',
  'Rekha',
  'Fatima',
  'Ayesha',
  'Priya',
  'Radha',
  'Geetha',
  'Nandini',
  'Sneha',
  'Swati',
  'Uma',
  'Vasanthi',
  'Padma',
  'Jyothi',
  'Bhavana',
  'Mamatha',
  'Roshni',
  'Deepika',
  'Shilpa',
  'Asha',
  'Neha',
  'Pallavi',
];
export const LAST_NAMES = [
  'Patil',
  'Kulkarni',
  'Hegde',
  'Naik',
  'Gowda',
  'Shetty',
  'Bhat',
  'Rao',
  'Reddy',
  'Nair',
  'Iyer',
  'Menon',
  'Pillai',
  'Sharma',
  'Verma',
  'Gupta',
  'Joshi',
  'Desai',
  'Shah',
  'Banerjee',
  'Das',
  'Khan',
  'Sheikh',
  'Ansari',
  "D'Souza",
  'Fernandes',
  'Pinto',
  'Kamath',
  'Prabhu',
  'Bhandary',
  'Jadhav',
  'Pawar',
  'Singh',
  'Chauhan',
  'Mishra',
  'Nayak',
  'Acharya',
  'Hiremath',
  'Angadi',
  'Mallya',
];
export const RELATIVE_PREFIX = ['S/O', 'D/O', 'W/O'];

export const CITIES: Array<{ city: string; state: string; pin: string; areas: string[] }> = [
  {
    city: 'Hubballi',
    state: 'Karnataka',
    pin: '580020',
    areas: ['Vidyanagar', 'Keshwapur', 'Gokul Road', 'Unkal', 'Navanagar'],
  },
  {
    city: 'Dharwad',
    state: 'Karnataka',
    pin: '580001',
    areas: ['Saptapur', 'Jubilee Circle', 'Kalyan Nagar', 'Hosayellapur'],
  },
  {
    city: 'Mangaluru',
    state: 'Karnataka',
    pin: '575001',
    areas: ['Kadri', 'Bejai', 'Hampankatta', 'Kodialbail', 'Surathkal'],
  },
  {
    city: 'Udupi',
    state: 'Karnataka',
    pin: '576101',
    areas: ['Manipal', 'Kunjibettu', 'Malpe', 'Indrali'],
  },
  { city: 'Belagavi', state: 'Karnataka', pin: '590001', areas: ['Tilakwadi', 'Shahapur', 'Camp'] },
];

export const SYMPTOMS = [
  'Fever and body ache since two days',
  'Cough and cold with sore throat',
  'Headache and dizziness',
  'Stomach pain and loose motions',
  'Pain in the knee while walking',
  'Breathlessness on climbing stairs',
  'Itching and skin rash',
  'High blood sugar, routine check',
  'Chest discomfort since morning',
  'Ear pain and blocked nose',
  'Back pain for one week',
  'Weakness and loss of appetite',
  'Child with fever and cough',
  'Routine antenatal check',
  'Blurred vision in the evening',
];

export const DIAGNOSES = [
  'Viral fever',
  'Upper respiratory tract infection',
  'Acute gastroenteritis',
  'Type 2 diabetes mellitus',
  'Essential hypertension',
  'Osteoarthritis of the knee',
  'Allergic dermatitis',
  'Acute otitis media',
  'Migraine',
  'Lumbar spondylosis',
  'Anaemia',
  'Bronchial asthma',
  'Refractive error',
  'Normal antenatal visit',
];

export const ADVICE = [
  'Rest, plenty of fluids, review if fever persists beyond three days.',
  'Avoid cold drinks and oily food. Review after one week.',
  'Regular walking, reduce salt, review with blood tests in one month.',
  'Hot fomentation and physiotherapy exercises.',
  'Steam inhalation twice a day, complete the course of medicines.',
  'Review with reports.',
];

const BASE_MEDICINES: Array<{ code: string; name: string; composition: string; form: string }> = [
  {
    code: 'PARA500',
    name: 'Paracetamol 500 mg',
    composition: 'Paracetamol 500 mg',
    form: 'Tablet',
  },
  { code: 'DOLO650', name: 'Dolo 650', composition: 'Paracetamol 650 mg', form: 'Tablet' },
  {
    code: 'AZI500',
    name: 'Azithromycin 500 mg',
    composition: 'Azithromycin 500 mg',
    form: 'Tablet',
  },
  {
    code: 'AMOXCLAV',
    name: 'Amoxicillin and Clavulanate 625',
    composition: 'Amoxicillin 500 mg + Clavulanic acid 125 mg',
    form: 'Tablet',
  },
  { code: 'CETRIZ10', name: 'Cetirizine 10 mg', composition: 'Cetirizine 10 mg', form: 'Tablet' },
  {
    code: 'PANTO40',
    name: 'Pantoprazole 40 mg',
    composition: 'Pantoprazole 40 mg',
    form: 'Tablet',
  },
  { code: 'ORS', name: 'ORS powder', composition: 'Oral rehydration salts', form: 'Sachet' },
  { code: 'METF500', name: 'Metformin 500 mg', composition: 'Metformin 500 mg', form: 'Tablet' },
  { code: 'AMLO5', name: 'Amlodipine 5 mg', composition: 'Amlodipine 5 mg', form: 'Tablet' },
  { code: 'TELMI40', name: 'Telmisartan 40 mg', composition: 'Telmisartan 40 mg', form: 'Tablet' },
  {
    code: 'ATORVA10',
    name: 'Atorvastatin 10 mg',
    composition: 'Atorvastatin 10 mg',
    form: 'Tablet',
  },
  { code: 'IBU400', name: 'Ibuprofen 400 mg', composition: 'Ibuprofen 400 mg', form: 'Tablet' },
  { code: 'DICLO50', name: 'Diclofenac 50 mg', composition: 'Diclofenac 50 mg', form: 'Tablet' },
  {
    code: 'CALD3',
    name: 'Calcium and Vitamin D3',
    composition: 'Calcium 500 mg + Vitamin D3 250 IU',
    form: 'Tablet',
  },
  {
    code: 'BCOMP',
    name: 'B-Complex with Vitamin C',
    composition: 'Vitamin B complex + Vitamin C',
    form: 'Capsule',
  },
  { code: 'ASPIRIN75', name: 'Aspirin 75 mg', composition: 'Aspirin 75 mg', form: 'Tablet' },
  {
    code: 'COUGHSYR',
    name: 'Cough syrup (expectorant)',
    composition: 'Ambroxol + Guaifenesin',
    form: 'Syrup',
  },
  {
    code: 'SALBUT',
    name: 'Salbutamol inhaler',
    composition: 'Salbutamol 100 mcg',
    form: 'Inhaler',
  },
  { code: 'MONTEL10', name: 'Montelukast 10 mg', composition: 'Montelukast 10 mg', form: 'Tablet' },
  { code: 'FOLIC5', name: 'Folic acid 5 mg', composition: 'Folic acid 5 mg', form: 'Tablet' },
  {
    code: 'IRON',
    name: 'Iron and Folic acid',
    composition: 'Ferrous ascorbate + Folic acid',
    form: 'Tablet',
  },
  {
    code: 'OFLOX',
    name: 'Ofloxacin eye drops',
    composition: 'Ofloxacin 0.3 percent',
    form: 'Eye drops',
  },
  {
    code: 'CARBOXY',
    name: 'Carboxymethylcellulose eye drops',
    composition: 'Carboxymethylcellulose 0.5 percent',
    form: 'Eye drops',
  },
  {
    code: 'NASAL',
    name: 'Xylometazoline nasal drops',
    composition: 'Xylometazoline 0.1 percent',
    form: 'Nasal drops',
  },
  {
    code: 'CLOBET',
    name: 'Clobetasol cream',
    composition: 'Clobetasol propionate 0.05 percent',
    form: 'Cream',
  },
  { code: 'DOMPER', name: 'Domperidone 10 mg', composition: 'Domperidone 10 mg', form: 'Tablet' },
  { code: 'LOPERA', name: 'Loperamide 2 mg', composition: 'Loperamide 2 mg', form: 'Capsule' },
  { code: 'GLIMEP1', name: 'Glimepiride 1 mg', composition: 'Glimepiride 1 mg', form: 'Tablet' },
  { code: 'CLOPID75', name: 'Clopidogrel 75 mg', composition: 'Clopidogrel 75 mg', form: 'Tablet' },
  {
    code: 'METOP25',
    name: 'Metoprolol 25 mg',
    composition: 'Metoprolol succinate 25 mg',
    form: 'Tablet',
  },
];

/**
 * What a doctor writes for each form of medicine: the dose names its own unit (a tablet, a capsule, a sachet, ml,
 * puffs, drops), the frequency is one the pharmacy can count (once, twice, three times a day) and the days are the
 * usual course. No "5 ml" for a tablet.
 */
export type Regimen = { doses: string[]; frequencies: string[]; durations: string[] };
const ORAL_FREQUENCIES = ['Once a day', 'Twice a day', 'Three times a day', 'At night'];
export const REGIMENS: Record<string, Regimen> = {
  Tablet: {
    doses: ['1 tablet'],
    frequencies: ORAL_FREQUENCIES,
    durations: ['5 days', '7 days', '10 days', '15 days', '1 month'],
  },
  Capsule: {
    doses: ['1 capsule'],
    frequencies: ORAL_FREQUENCIES,
    durations: ['5 days', '7 days', '10 days', '15 days'],
  },
  Sachet: {
    doses: ['1 sachet'],
    frequencies: ['Twice a day', 'Three times a day'],
    durations: ['3 days', '5 days'],
  },
  Syrup: {
    doses: ['5 ml', '10 ml'],
    frequencies: ['Twice a day', 'Three times a day'],
    durations: ['3 days', '5 days', '7 days'],
  },
  Inhaler: {
    doses: ['2 puffs'],
    frequencies: ['Twice a day', 'Three times a day'],
    durations: ['7 days', '15 days', '1 month'],
  },
  'Eye drops': {
    doses: ['2 drops'],
    frequencies: ['Three times a day', 'Four times a day'],
    durations: ['5 days', '7 days', '10 days'],
  },
  'Nasal drops': {
    doses: ['2 drops'],
    frequencies: ['Twice a day', 'Three times a day'],
    durations: ['5 days', '7 days'],
  },
  Cream: {
    doses: ['Apply a thin layer'],
    frequencies: ['Twice a day'],
    durations: ['7 days', '10 days'],
  },
};

/** The prescription of Vasanthi Bhat, written by hand so "Bill this" can be tried after every dev reset (15, 15 and 30 tablets). */
export const PINNED_PRESCRIPTION = {
  patient: {
    name: 'Vasanthi Bhat',
    gender: 'F',
    dateOfBirth: '1968-03-14',
    phone: '9845778899',
    addressStreet: '14, Vidyanagar Main Road',
    addressArea: 'Vidyanagar',
    addressCity: 'Hubballi',
    addressState: 'Karnataka',
    addressPincode: '580021',
  },
  lines: [
    { code: 'GLIMEP1', dose: '1 tablet', frequency: 'Once a day', duration: '15 days' },
    { code: 'ATORVA10', dose: '1 tablet', frequency: 'Once a day', duration: '15 days' },
    { code: 'DOMPER', dose: '1 tablet', frequency: 'Three times a day', duration: '10 days' },
  ],
};

/** The medicines of that prescription are always well stocked and far from expiry. */
export const PINNED_CODES: ReadonlySet<string> = new Set(
  PINNED_PRESCRIPTION.lines.map((l) => l.code),
);

/**
 * GST of the showcase medicines, in basis points: 5% for most, 12% for the others (the two rates the manual test uses).
 * Three are left WITHOUT a rate on purpose, so the "GST not set" refusal and the dashboard box can still be tried.
 */
export const GST_12 = [
  'AZI500',
  'AMOXCLAV',
  'PANTO40',
  'TELMI40',
  'ATORVA10',
  'DICLO50',
  'CLOPID75',
  'MONTEL10',
  'OFLOX',
];
export const WITHOUT_GST = ['FOLIC5', 'IRON', 'CLOBET'];

/** Laboratory and imaging tests with their price in whole rupees. */
export const TESTS: Array<{ code: string; name: string; price: number }> = [
  { code: 'CBC', name: 'Complete blood count', price: 300 },
  { code: 'HB', name: 'Haemoglobin', price: 120 },
  { code: 'ESR', name: 'ESR', price: 100 },
  { code: 'FBS', name: 'Fasting blood sugar', price: 80 },
  { code: 'PPBS', name: 'Post-meal blood sugar', price: 80 },
  { code: 'HBA1C', name: 'HbA1c', price: 450 },
  { code: 'LIPID', name: 'Lipid profile', price: 600 },
  { code: 'LFT', name: 'Liver function test', price: 650 },
  { code: 'KFT', name: 'Kidney function test', price: 600 },
  { code: 'TSH', name: 'Thyroid stimulating hormone', price: 350 },
  { code: 'URINE', name: 'Urine routine', price: 120 },
  { code: 'STOOL', name: 'Stool routine', price: 120 },
  { code: 'WIDAL', name: 'Widal test', price: 250 },
  { code: 'DENGUE', name: 'Dengue NS1 antigen', price: 700 },
  { code: 'MALARIA', name: 'Malaria parasite', price: 300 },
  { code: 'CRP', name: 'C-reactive protein', price: 450 },
  { code: 'VITD', name: 'Vitamin D', price: 1100 },
  { code: 'B12', name: 'Vitamin B12', price: 900 },
  { code: 'ECG', name: 'ECG', price: 250 },
  { code: 'ECHO', name: '2D Echo', price: 1800 },
  { code: 'TMT', name: 'Treadmill test', price: 1500 },
  { code: 'XRAYCH', name: 'X-ray chest', price: 400 },
  { code: 'XRAYKN', name: 'X-ray knee', price: 450 },
  { code: 'USGAB', name: 'Ultrasound abdomen', price: 900 },
  { code: 'OCT', name: 'OCT retina', price: 1200 },
  { code: 'PTA', name: 'Pure tone audiometry', price: 500 },
];

export const MEDICINES = BASE_MEDICINES.map((medicine) => {
  const detail = MEDICINE_DETAILS[medicine.code];
  return {
    ...medicine,
    ...(detail ?? {}),
    // tablets and capsules may be sold one by one; bottles, tubes and inhalers are sold whole
    canBeSoldLoose: detail ? detail.unit === 'TABLET' || detail.unit === 'CAPSULE' : false,
    gstRateBp: WITHOUT_GST.includes(medicine.code)
      ? null
      : GST_12.includes(medicine.code)
        ? 1200
        : 500,
  };
});
