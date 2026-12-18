import { photoWriteUrl, type PhotoKind } from '@/config/photo';
import { uploadPicture } from '@/lib/images/client';
import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';

export const uploadPhoto = (
  kind: PhotoKind,
  file: File,
): Promise<PatientsApiResult<{ sha256: string }>> =>
  uploadPicture<{ sha256: string }>(photoWriteUrl(kind), file);

export const removePhoto = (kind: PhotoKind): Promise<PatientsApiResult<{ ok: boolean }>> =>
  patientsApi<{ ok: boolean }>(photoWriteUrl(kind), { method: 'DELETE' });
