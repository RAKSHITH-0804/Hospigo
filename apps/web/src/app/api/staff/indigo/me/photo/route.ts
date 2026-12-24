import { photoConfig } from '@/config/photo';
import { assertOrigin } from '@/lib/auth/http';
import { staffRoute } from '@/lib/auth/staff-route';
import { proxyPictureUpload } from '@/lib/images/route-upload';

/** PUT /api/staff/indigo/me/photo: add or change MY photo (HQ people). */
export async function PUT(request: Request) {
  return proxyPictureUpload(request, '/indigo/me/photo', {
    maxBodyBytes: photoConfig.bffMaxBodyBytes,
  });
}

/** DELETE /api/staff/indigo/me/photo: remove MY photo (HQ people). */
export async function DELETE(request: Request) {
  const originError = assertOrigin(request);
  if (originError) {
    return originError;
  }
  return staffRoute({ method: 'DELETE', request, path: '/indigo/me/photo' });
}
