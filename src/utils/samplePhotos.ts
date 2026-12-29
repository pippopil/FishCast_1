import pikeImg from '../assets/images/catch_pike_sample.webp';
import perchImg from '../assets/images/catch_perch_sample.webp';
import zanderImg from '../assets/images/catch_zander_sample.webp';

const SAMPLE_PHOTO_MAP: Record<string, string> = {
  'sample:pike': pikeImg,
  'sample:perch': perchImg,
  'sample:zander': zanderImg,
};

export function resolveReportPhotoUrl(photoUrl: string | null | undefined): string | null {
  if (!photoUrl) return null;
  return SAMPLE_PHOTO_MAP[photoUrl] ?? photoUrl;
}
