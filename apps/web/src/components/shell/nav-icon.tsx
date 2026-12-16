import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BedDouble,
  Building2,
  ClipboardList,
  FlaskConical,
  Languages,
  LibraryBig,
  LayoutDashboard,
  Package,
  Pill,
  Rocket,
  ScanLine,
  Settings,
  UserCog,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS: Record<string, LucideIcon> = {
  patients: Users,
  dashboard: LayoutDashboard,
  opd: ClipboardList,
  ipd: BedDouble,
  pharmacy: Pill,
  lab: FlaskConical,
  investigations: FlaskConical,
  radiology: ScanLine,
  settings: Settings,
  hospitals: Building2,
  modules: Package,
  imports: Package,
  staff: Users,
  administration: UserCog,
  onboard: Rocket,
  library: LibraryBig,
  terminology: Languages,
  activity: Activity,
  health: LayoutDashboard,
};

export function NavIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = (name && ICONS[name]) || LayoutDashboard;
  return <Icon aria-hidden="true" className={cn('shell-nav-icon', className)} />;
}
