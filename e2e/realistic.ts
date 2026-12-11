/**
 * Realistic names for the data the browser tests create. Whatever a test types into a screen can be seen in the
 * pictures and by a person watching, so it reads like real data (Indian names, real drug names, lot numbers), never
 * "E2E", "Test" or a random code. A name is picked from a pool by a hash of a unique tail, so the same call gives the
 * same name inside one run, and two runs rarely meet the same one.
 */
const FIRST = [
  'Aarav',
  'Aditya',
  'Ananya',
  'Anjali',
  'Arjun',
  'Bhavna',
  'Chetan',
  'Deepa',
  'Farhan',
  'Gauri',
  'Harish',
  'Isha',
  'Jayant',
  'Kavya',
  'Lakshmi',
  'Manish',
  'Nandini',
  'Omkar',
  'Pallavi',
  'Rahul',
  'Sneha',
  'Tarun',
  'Uma',
  'Vivek',
  'Yamini',
] as const;
const LAST = [
  'Agarwal',
  'Bhat',
  'Chandra',
  'Deshmukh',
  'Gowda',
  'Hegde',
  'Iyer',
  'Joshi',
  'Kamath',
  'Kulkarni',
  'Menon',
  'Nair',
  'Pai',
  'Patil',
  'Rao',
  'Reddy',
  'Shenoy',
  'Sharma',
  'Shetty',
  'Verma',
] as const;
const DRUG = [
  ['Amoxicillin', '500 mg', 'Capsule'],
  ['Azithromycin', '250 mg', 'Tablet'],
  ['Cetirizine', '10 mg', 'Tablet'],
  ['Pantoprazole', '40 mg', 'Tablet'],
  ['Metformin', '500 mg', 'Tablet'],
  ['Amlodipine', '5 mg', 'Tablet'],
  ['Atorvastatin', '10 mg', 'Tablet'],
  ['Ibuprofen', '400 mg', 'Tablet'],
  ['Cefixime', '200 mg', 'Tablet'],
  ['Montelukast', '10 mg', 'Tablet'],
  ['Levocetirizine', '5 mg', 'Tablet'],
  ['Domperidone', '10 mg', 'Tablet'],
  ['Telmisartan', '40 mg', 'Tablet'],
  ['Rabeprazole', '20 mg', 'Tablet'],
  ['Doxycycline', '100 mg', 'Capsule'],
  ['Ofloxacin', '200 mg', 'Tablet'],
  ['Losartan', '50 mg', 'Tablet'],
  ['Glimepiride', '2 mg', 'Tablet'],
  ['Clopidogrel', '75 mg', 'Tablet'],
  ['Ranitidine', '150 mg', 'Tablet'],
] as const;
const MAKER = [
  'Cipla',
  'Sun Pharma',
  'Zydus',
  'Lupin',
  'Alkem',
  'Mankind',
  'Torrent',
  'Glenmark',
  'Intas',
  'Micro Labs',
] as const;
const SUPPLIER_A = [
  'Sri Lakshmi',
  'Venkateshwara',
  'Annapurna',
  'Balaji',
  'Ganesh',
  'Maruti',
  'Shanti',
  'Krishna',
] as const;
const SUPPLIER_B = [
  'Medical Distributors',
  'Pharma Traders',
  'Drug House',
  'Medicals',
  'Healthcare Agencies',
] as const;
const AREA = [
  'Gandhi Bazaar',
  'MG Road',
  'Station Road',
  'Market Street',
  'Jayanagar',
  'Rajajinagar',
  'Malleshwaram',
  'Indiranagar',
  'Koramangala',
  'Basavanagudi',
  'Sadashivanagar',
  'Vijayanagar',
  'Banashankari',
  'Yeshwanthpur',
  'Hebbal',
  'Whitefield',
] as const;
const CITY = [
  'Bengaluru',
  'Mysuru',
  'Hubballi',
  'Mangaluru',
  'Belagavi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;
const HOSPITAL_A = [
  'Sahyadri',
  'Kaveri',
  'Nilgiri',
  'Malabar',
  'Konkan',
  'Deccan',
  'Godavari',
  'Narmada',
] as const;
const HOSPITAL_B = [
  'Multispeciality',
  'Heart and Eye',
  'Women and Children',
  'Medical Centre',
  'Trauma and Ortho',
  'Maternity',
  'Kidney Care',
  'Cancer',
] as const;
const XRAY = [
  'X-Ray Chest PA View',
  'X-Ray Knee AP and Lateral',
  'X-Ray Lumbosacral Spine',
  'X-Ray Abdomen Erect',
] as const;
const USG = ['USG Abdomen and Pelvis', 'USG KUB', 'USG Thyroid', 'USG Obstetric'] as const;

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}
const pick = <T>(list: readonly T[], seed: string, salt: string): T =>
  list[hash(`${salt}:${seed}`) % list.length]!;

let tailSeq = 0;
/**
 * A tail for a code or a lot that is new on every call: the month, then characters of the clock and a counter, so two
 * files of one run, or two runs, never meet the same one.
 */
export function runTail(): string {
  const now = new Date();
  const yymm = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
  tailSeq += 1;
  const clock = Date.now().toString(36).toUpperCase().slice(-4);
  return `${yymm}${clock}${tailSeq.toString(36).toUpperCase()}`;
}

export function personNameFor(seed: string): string {
  return `${pick(FIRST, seed, 'f')} ${pick(LAST, seed, 'l')}`;
}
export function medicineNameFor(seed: string): string {
  const [drug, strength, form] = pick(DRUG, seed, 'd');
  return `${drug} ${strength} ${form}, ${pick(MAKER, seed, 'm')}`;
}
export function supplierNameFor(seed: string): string {
  return `${pick(SUPPLIER_A, seed, 'a')} ${pick(SUPPLIER_B, seed, 'b')}, ${pick(AREA, seed, 'r')}, ${pick(CITY, seed, 'c')}`;
}
export function hospitalNameFor(seed: string): string {
  return `${pick(HOSPITAL_A, seed, 'h')} ${pick(HOSPITAL_B, seed, 'k')} Hospital, ${pick(CITY, seed, 'y')}`;
}
export const investigationNameFor = (seed: string, kind: 'xray' | 'usg'): string =>
  kind === 'xray' ? pick(XRAY, seed, 'x') : pick(USG, seed, 'u');

/** "Kavya Rao" -> kavya.rao@<tail>.example.org (a hospital-style address that can never receive mail). */
export const emailFor = (name: string, tail: string): string =>
  `${name
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .trim()
    .replace(/ +/g, '.')}@${tail.toLowerCase()}.example.org`;

/** Makers that the fixture catalogue does not use, so a medicine made by a test never shares its name with a fixture one. */
const OWN_MAKER = [
  'Lupin',
  'Alkem',
  'Mankind',
  'Torrent',
  'Glenmark',
  'Intas',
  'Micro Labs',
] as const;
export const makerFor = (seed: string): string => pick(OWN_MAKER, seed, 'm');
