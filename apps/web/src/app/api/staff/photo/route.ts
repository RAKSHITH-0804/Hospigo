import { photoConfig } from '@/config/photo';
import { assertOrigin } from '@/lib/auth/http';
import { staffRoute } from '@/lib/auth/staff-route';
import { proxyPictureUpload } from '@/lib/images/route-upload';

/** PUT /api/staff/photo: add or change MY photo (the API checks the real bytes, JPG or PNG, 2 MB). */
export async function PUT(request: Request) {
  return proxyPictureUpload(request, '/account/photo', {
    maxBodyBytes: photoConfig.bffMaxBodyBytes,
  });
}

/** DELETE /api/staff/photo: remove MY photo (the stored bytes are deleted). */
export async function DELETE(request: Request) {
  const originError = assertOrigin(request);
  if (originError) {
    return originError;
  }
  return staffRoute({ method: 'DELETE', request, path: '/account/photo' });
}
