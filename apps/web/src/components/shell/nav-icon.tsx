import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BedDouble,
  Building2,
  BarChart3,
  ClipboardList,
  FileText,
  FlaskConical,
  Languages,
  LibraryBig,
  LayoutDashboard,
  LayoutGrid,
  Package,
  Pill,
  ReceiptText,
  Rocket,
  ScanLine,
  Settings,
  ShieldCheck,
  Stethoscope,
  Undo2,
  UserRound,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS: Record<string, LucideIcon> = {
  patients: Users,
  dashboard: LayoutGrid,
  opd: Stethoscope,
  ipd: BedDouble,
  pharmacy: Pill,
  lab: FlaskConical,
  investigations: FlaskConical,
  billing: ReceiptText,
  refunds: Undo2,
  radiology: ScanLine,
  'radiology-worklist': ClipboardList,
  'radiology-reports': FileText,
  'radiology-totals': BarChart3,
  settings: Settings,
  hospitals: Building2,
  modules: Package,
  imports: Package,
  staff: Users,
  administration: ShieldCheck,
  onboard: Rocket,
  library: LibraryBig,
  terminology: Languages,
  activity: Activity,
  health: LayoutDashboard,
  profile: UserRound,
};

export function NavIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = (name && ICONS[name]) || LayoutDashboard;
  return <Icon aria-hidden="true" className={cn('shell-nav-icon', className)} />;
}
