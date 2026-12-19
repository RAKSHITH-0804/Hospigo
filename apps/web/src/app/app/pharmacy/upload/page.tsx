import { redirect } from 'next/navigation';
import { SETTINGS_BASE_ROUTE } from '@/config/settings-sections';

/** The Pharmacy upload moved: every list is uploaded from Settings, Upload lists (old links keep working). */
export default function PharmacyUploadPage() {
  redirect(`${SETTINGS_BASE_ROUTE}/upload-lists`);
}
