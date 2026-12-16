/**
 * Names of the test fixtures (hospigo_test only). Everything here can appear on a screen, so it is written like real
 * data: Indian hospital, people, investigation and medicine names. A scan test (fixture-names.spec.ts) fails if a
 * word like Demo, Mock, Test, Seed, Sample, North or South appears in these names.
 */
export type FixtureHospital = {
  code: string;
  name: string;
  /** hyphen-only, lower case: the email domain is `<slug>.example.org` and the access codes start with it */
  slug: string;
  branches: Array<{ code: string; name: string; isMain: boolean; accessSuffix: string }>;
  people: {
    superAdmin: string;
    branchAdmin: string;
    staff: string;
    mustChange: string;
    doctors: string[];
    receptionists: string[];
    nurses: string[];
  };
};

export const FIXTURE_HOSPITALS: readonly FixtureHospital[] = [
  {
    code: 'LAKESHORE',
    name: 'Lakeshore Hospital',
    slug: 'lakeshore',
    branches: [
      { code: 'MAIN', name: 'Main Branch', isMain: true, accessSuffix: 'main' },
      { code: 'EAST', name: 'East Wing', isMain: false, accessSuffix: 'east' },
    ],
    people: {
      superAdmin: 'Anil Kulkarni',
      branchAdmin: 'Meera Iyer',
      staff: 'Suresh Patil',
      mustChange: 'Divya Nambiar',
      doctors: ['Rajesh Shetty', 'Sunita Deshpande', 'Prakash Hegde', 'Anjali Bhat', 'Mohan Pai'],
      receptionists: ['Kavita Rao', 'Manoj Gowda'],
      nurses: ['Lakshmi Menon', 'Geeta Naik'],
    },
  },
  {
    code: 'GREENFIELD',
    name: 'Greenfield Hospital',
    slug: 'greenfield',
    branches: [
      { code: 'MAIN', name: 'Main Branch', isMain: true, accessSuffix: 'main' },
      { code: 'WEST', name: 'West Wing', isMain: false, accessSuffix: 'west' },
    ],
    people: {
      superAdmin: 'Vikram Singh',
      branchAdmin: 'Pooja Joshi',
      staff: 'Ravi Kumar',
      mustChange: 'Anita Desai',
      doctors: ['Amit Verma', 'Neha Kapoor', 'Sanjay Gupta'],
      receptionists: ['Farah Khan', 'Deepak Mishra'],
      nurses: ['Rekha Pillai', 'Sunil Yadav'],
    },
  },
] as const;

export const FIXTURE_PHARMACY_PEOPLE = {
  pharmacist: 'Arjun Reddy',
  pharmacyAdmin: 'Priya Sharma',
} as const;

/** The Radiology people of the browser tests (from the Radiology starting sets). */
export const FIXTURE_RADIOLOGY_PEOPLE = {
  radiologist: 'Rohan Mehta',
  technician: 'Suresh Pillai',
  counter: 'Divya Kamath',
  admin: 'Anjali Nair',
} as const;

/** "Sunita Deshpande" at lakeshore -> sunita.deshpande@lakeshore.example.org */
export const emailOfPerson = (name: string, slug: string): string =>
  `${name
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .trim()
    .replace(/ +/g, '.')}@${slug}.example.org`;

export const FIXTURE_LEAVE_REASON = 'Annual leave';

/** 80 investigations (the OPD price list). */
export const FIXTURE_INVESTIGATIONS: readonly string[] = [
  'Complete Blood Count',
  'Haemoglobin',
  'ESR',
  'Blood Group and Rh Type',
  'Peripheral Smear',
  'Platelet Count',
  'Fasting Blood Sugar',
  'Post Prandial Blood Sugar',
  'Random Blood Sugar',
  'HbA1c',
  'Lipid Profile',
  'Serum Cholesterol',
  'Serum Triglycerides',
  'HDL Cholesterol',
  'Liver Function Panel',
  'Serum Bilirubin',
  'SGOT (AST)',
  'SGPT (ALT)',
  'Alkaline Phosphatase',
  'Serum Albumin',
  'Kidney Function Panel',
  'Blood Urea',
  'Serum Creatinine',
  'Serum Uric Acid',
  'Serum Sodium',
  'Serum Potassium',
  'Serum Calcium',
  'Serum Phosphorus',
  'Serum Magnesium',
  'Thyroid Profile (T3, T4, TSH)',
  'TSH',
  'Free T4',
  'Vitamin D (25-OH)',
  'Vitamin B12',
  'Serum Ferritin',
  'Serum Iron',
  'Urine Routine',
  'Urine Culture and Sensitivity',
  'Urine Microalbumin',
  'Stool Routine',
  'Stool Occult Blood',
  'Blood Culture and Sensitivity',
  'Widal Titre',
  'Dengue NS1 Antigen',
  'Dengue IgM and IgG',
  'Malaria Antigen',
  'Typhoid IgM',
  'HIV 1 and 2 Antibody',
  'HBsAg',
  'Anti HCV Antibody',
  'VDRL',
  'C-Reactive Protein',
  'Rheumatoid Factor',
  'ASO Titre',
  'Prothrombin Time (PT/INR)',
  'APTT',
  'D-Dimer',
  'Troponin I',
  'CK-MB',
  'Serum Amylase',
  'Serum Lipase',
  'PSA (Total)',
  'Pregnancy Detection (Urine)',
  'Beta HCG (Serum)',
  'X-Ray Chest PA View',
  'X-Ray Abdomen',
  'X-Ray Knee Joint',
  'X-Ray Spine Lumbosacral',
  'Ultrasound Abdomen and Pelvis',
  'Ultrasound Pelvis',
  'Ultrasound Thyroid',
  'ECG (12 Lead)',
  '2D Echocardiography',
  'Treadmill Stress ECG',
  'Spirometry (Pulmonary Function)',
  'CT Scan Brain (Plain)',
  'CT Scan Chest',
  'MRI Brain',
  'MRI Lumbar Spine',
  'Audiometry',
];

type MedicineBase = { drug: string; strength: string; form: 'TABLET' | 'SYRUP' | 'INJECTION' };
const FORM_WORD = { TABLET: 'Tablet', SYRUP: 'Syrup', INJECTION: 'Injection' } as const;

const MEDICINE_BASES: readonly MedicineBase[] = [
  { drug: 'Paracetamol', strength: '500 mg', form: 'TABLET' },
  { drug: 'Paracetamol', strength: '650 mg', form: 'TABLET' },
  { drug: 'Paracetamol', strength: '125 mg/5 ml', form: 'SYRUP' },
  { drug: 'Ibuprofen', strength: '400 mg', form: 'TABLET' },
  { drug: 'Diclofenac', strength: '50 mg', form: 'TABLET' },
  { drug: 'Diclofenac', strength: '75 mg/3 ml', form: 'INJECTION' },
  { drug: 'Aceclofenac', strength: '100 mg', form: 'TABLET' },
  { drug: 'Amoxicillin', strength: '500 mg', form: 'TABLET' },
  { drug: 'Amoxicillin and Clavulanic Acid', strength: '625 mg', form: 'TABLET' },
  { drug: 'Azithromycin', strength: '500 mg', form: 'TABLET' },
  { drug: 'Azithromycin', strength: '200 mg/5 ml', form: 'SYRUP' },
  { drug: 'Cefixime', strength: '200 mg', form: 'TABLET' },
  { drug: 'Cefixime', strength: '50 mg/5 ml', form: 'SYRUP' },
  { drug: 'Ceftriaxone', strength: '1 g', form: 'INJECTION' },
  { drug: 'Ciprofloxacin', strength: '500 mg', form: 'TABLET' },
  { drug: 'Levofloxacin', strength: '500 mg', form: 'TABLET' },
  { drug: 'Doxycycline', strength: '100 mg', form: 'TABLET' },
  { drug: 'Metronidazole', strength: '400 mg', form: 'TABLET' },
  { drug: 'Metronidazole', strength: '200 mg/5 ml', form: 'SYRUP' },
  { drug: 'Cefuroxime', strength: '500 mg', form: 'TABLET' },
  { drug: 'Gentamicin', strength: '80 mg/2 ml', form: 'INJECTION' },
  { drug: 'Amikacin', strength: '500 mg/2 ml', form: 'INJECTION' },
  { drug: 'Pantoprazole', strength: '40 mg', form: 'TABLET' },
  { drug: 'Pantoprazole', strength: '40 mg', form: 'INJECTION' },
  { drug: 'Omeprazole', strength: '20 mg', form: 'TABLET' },
  { drug: 'Rabeprazole', strength: '20 mg', form: 'TABLET' },
  { drug: 'Ranitidine', strength: '150 mg', form: 'TABLET' },
  { drug: 'Domperidone', strength: '10 mg', form: 'TABLET' },
  { drug: 'Ondansetron', strength: '4 mg', form: 'TABLET' },
  { drug: 'Ondansetron', strength: '4 mg/2 ml', form: 'INJECTION' },
  { drug: 'Metoclopramide', strength: '10 mg', form: 'TABLET' },
  { drug: 'Cetirizine', strength: '10 mg', form: 'TABLET' },
  { drug: 'Cetirizine', strength: '5 mg/5 ml', form: 'SYRUP' },
  { drug: 'Levocetirizine', strength: '5 mg', form: 'TABLET' },
  { drug: 'Montelukast', strength: '10 mg', form: 'TABLET' },
  { drug: 'Salbutamol', strength: '2 mg', form: 'TABLET' },
  { drug: 'Salbutamol', strength: '2 mg/5 ml', form: 'SYRUP' },
  { drug: 'Ambroxol', strength: '30 mg/5 ml', form: 'SYRUP' },
  { drug: 'Dextromethorphan', strength: '10 mg/5 ml', form: 'SYRUP' },
  { drug: 'Metformin', strength: '500 mg', form: 'TABLET' },
  { drug: 'Metformin', strength: '1000 mg', form: 'TABLET' },
  { drug: 'Glimepiride', strength: '2 mg', form: 'TABLET' },
  { drug: 'Gliclazide', strength: '80 mg', form: 'TABLET' },
  { drug: 'Sitagliptin', strength: '100 mg', form: 'TABLET' },
  { drug: 'Insulin Human Regular', strength: '40 IU/ml', form: 'INJECTION' },
  { drug: 'Amlodipine', strength: '5 mg', form: 'TABLET' },
  { drug: 'Telmisartan', strength: '40 mg', form: 'TABLET' },
  { drug: 'Losartan', strength: '50 mg', form: 'TABLET' },
  { drug: 'Atenolol', strength: '50 mg', form: 'TABLET' },
  { drug: 'Metoprolol', strength: '50 mg', form: 'TABLET' },
  { drug: 'Enalapril', strength: '5 mg', form: 'TABLET' },
  { drug: 'Furosemide', strength: '40 mg', form: 'TABLET' },
  { drug: 'Furosemide', strength: '20 mg/2 ml', form: 'INJECTION' },
  { drug: 'Atorvastatin', strength: '10 mg', form: 'TABLET' },
  { drug: 'Atorvastatin', strength: '20 mg', form: 'TABLET' },
  { drug: 'Rosuvastatin', strength: '10 mg', form: 'TABLET' },
  { drug: 'Clopidogrel', strength: '75 mg', form: 'TABLET' },
  { drug: 'Aspirin', strength: '75 mg', form: 'TABLET' },
  { drug: 'Warfarin', strength: '5 mg', form: 'TABLET' },
  { drug: 'Levothyroxine', strength: '50 mcg', form: 'TABLET' },
  { drug: 'Levothyroxine', strength: '100 mcg', form: 'TABLET' },
  { drug: 'Prednisolone', strength: '10 mg', form: 'TABLET' },
  { drug: 'Dexamethasone', strength: '4 mg/ml', form: 'INJECTION' },
  { drug: 'Hydrocortisone', strength: '100 mg', form: 'INJECTION' },
  { drug: 'Folic Acid', strength: '5 mg', form: 'TABLET' },
  { drug: 'Ferrous Sulphate and Folic Acid', strength: '100 mg', form: 'TABLET' },
  { drug: 'Calcium and Vitamin D3', strength: '500 mg', form: 'TABLET' },
  { drug: 'Vitamin B Complex', strength: 'Forte', form: 'TABLET' },
  { drug: 'Vitamin C', strength: '500 mg', form: 'TABLET' },
  { drug: 'Cholecalciferol', strength: '60000 IU', form: 'TABLET' },
  { drug: 'Methylcobalamin', strength: '1500 mcg', form: 'TABLET' },
  { drug: 'Methylcobalamin', strength: '1500 mcg/ml', form: 'INJECTION' },
  { drug: 'Zinc Sulphate', strength: '20 mg', form: 'TABLET' },
  { drug: 'ORS', strength: '21.8 g', form: 'SYRUP' },
  { drug: 'Lactulose', strength: '10 g/15 ml', form: 'SYRUP' },
  { drug: 'Sodium Valproate', strength: '200 mg', form: 'TABLET' },
  { drug: 'Levetiracetam', strength: '500 mg', form: 'TABLET' },
  { drug: 'Phenytoin', strength: '100 mg', form: 'TABLET' },
  { drug: 'Alprazolam', strength: '0.25 mg', form: 'TABLET' },
  { drug: 'Escitalopram', strength: '10 mg', form: 'TABLET' },
  { drug: 'Sertraline', strength: '50 mg', form: 'TABLET' },
  { drug: 'Tramadol', strength: '50 mg', form: 'TABLET' },
  { drug: 'Tramadol', strength: '50 mg/ml', form: 'INJECTION' },
  { drug: 'Tamsulosin', strength: '0.4 mg', form: 'TABLET' },
  { drug: 'Fluconazole', strength: '150 mg', form: 'TABLET' },
  { drug: 'Albendazole', strength: '400 mg', form: 'TABLET' },
  { drug: 'Ivermectin', strength: '12 mg', form: 'TABLET' },
  { drug: 'Hyoscine Butylbromide', strength: '10 mg', form: 'TABLET' },
  { drug: 'Hyoscine Butylbromide', strength: '20 mg/ml', form: 'INJECTION' },
  { drug: 'Tranexamic Acid', strength: '500 mg', form: 'TABLET' },
  { drug: 'Tranexamic Acid', strength: '500 mg/5 ml', form: 'INJECTION' },
  { drug: 'Oxytocin', strength: '10 IU/ml', form: 'INJECTION' },
  { drug: 'Adrenaline', strength: '1 mg/ml', form: 'INJECTION' },
  { drug: 'Atropine', strength: '0.6 mg/ml', form: 'INJECTION' },
  { drug: 'Tetanus Toxoid', strength: '0.5 ml', form: 'INJECTION' },
  { drug: 'Normal Saline', strength: '0.9% 500 ml', form: 'INJECTION' },
  { drug: 'Ondansetron', strength: '8 mg', form: 'TABLET' },
  { drug: 'Losartan and Hydrochlorothiazide', strength: '50 mg/12.5 mg', form: 'TABLET' },
  { drug: 'Bisacodyl', strength: '5 mg', form: 'TABLET' },
  { drug: 'Dicyclomine', strength: '20 mg', form: 'TABLET' },
];

/** Makers shown in brackets (as on an Indian pharmacy shelf); 100 medicines x 3 makers = 300. */
const MAKERS = ['Cipla', 'Sun Pharma', 'Zydus'] as const;

export type FixtureMedicine = { name: string; composition: string; form: MedicineBase['form'] };

export const FIXTURE_MEDICINE_COUNT = MEDICINE_BASES.length * MAKERS.length;

export const fixtureMedicine = (n: number): FixtureMedicine => {
  const base = MEDICINE_BASES[(n - 1) % MEDICINE_BASES.length]!;
  const maker = MAKERS[Math.floor((n - 1) / MEDICINE_BASES.length) % MAKERS.length]!;
  return {
    name: `${base.drug} ${base.strength} ${FORM_WORD[base.form]} (${maker})`,
    composition: `${base.drug} ${base.strength}`,
    form: base.form,
  };
};
