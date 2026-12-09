// api/_photos.js: photos on "Sell a part" listings, kept in Vercel Blob.
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// The seller's browser shrinks each photo to a JPEG before it is sent, which also drops
// the camera's location data. Here every photo is checked again, stored, and tracked on
// the listing as { id, url, thumb, w, h, status }. A photo is only shown to buyers once
// its listing is approved and the photo itself was kept.
//
// Env vars (Vercel adds them when a Blob store is connected to the project):
//   BLOB_READ_WRITE_TOKEN, or BLOB_STORE_ID with Vercel's own sign-in for functions

export const MAX_PHOTOS = 4;
const MAX_FULL = 700 * 1024;    // one photo as sent by the form is well under this
const MAX_THUMB = 150 * 1024;
const MAX_SIDE = 4000;

export const blobConfigured = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

// Width and height of a JPEG, or null when the bytes are not a JPEG that can be read.
export function jpegSize(buf) {
  if (!buf || buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  let at = 2;
  while (at + 9 < buf.length) {
    if (buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    if (marker === 0xff) { at += 1; continue; }                                   // padding
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    const length = buf.readUInt16BE(at + 2);
    if (length < 2) return null;
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      const h = buf.readUInt16BE(at + 5), w = buf.readUInt16BE(at + 7);
      return w > 0 && h > 0 ? { w, h } : null;
    }
    if (marker === 0xda) return null;                                              // picture data before any size
    at += 2 + length;
  }
  return null;
}

function decode(value, limit) {
  if (typeof value !== 'string' || !value) return null;
  const text = value.replace(/^data:image\/jpeg;base64,/, '');
  if (text.length > Math.ceil(limit / 3) * 4 + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const buf = Buffer.from(text, 'base64');
  return buf.length && buf.length <= limit ? buf : null;
}

// Reads the photos sent with a listing. Gives { photos } ready to store, or { error } in plain words.
export function readPhotos(raw) {
  if (raw == null || (Array.isArray(raw) && !raw.length)) return { photos: [] };
  if (!Array.isArray(raw)) return { error: 'The photos could not be read. Remove them and add them again.' };
  if (raw.length > MAX_PHOTOS) return { error: `A listing can have up to ${MAX_PHOTOS} photos.` };
  const photos = [];
  for (const item of raw) {
    const full = decode(item && item.full, MAX_FULL);
    const thumb = decode(item && item.thumb, MAX_THUMB);
    const size = full && jpegSize(full);
    if (!full || !thumb || !size || !jpegSize(thumb) || size.w > MAX_SIDE || size.h > MAX_SIDE) {
      return { error: 'One of the photos could not be read. Remove it and add it again, or send the listing without it.' };
    }
    photos.push({ full, thumb, w: size.w, h: size.h });
  }
  return { photos };
}

// Stores the photos for one listing. Gives the list to keep on the listing.
// If any upload fails, whatever was stored is removed again and the error is thrown.
export async function storePhotos(listingId, photos) {
  if (!photos.length) return [];
  const { put } = await import('@vercel/blob');
  // Kept in browsers for a day at most, so a photo that is removed later does not linger.
  const options = { access: 'public', contentType: 'image/jpeg', addRandomSuffix: true, cacheControlMaxAge: 86400 };
  const done = await Promise.allSettled(photos.flatMap((p, i) => [
    put(`listings/${listingId}/${i + 1}.jpg`, p.full, options),
    put(`listings/${listingId}/${i + 1}-small.jpg`, p.thumb, options)
  ]));
  const failed = done.find(r => r.status === 'rejected');
  if (failed) {
    await removeFiles(done.filter(r => r.status === 'fulfilled').map(r => r.value.url));
    throw failed.reason;
  }
  return photos.map((p, i) => ({
    id: `p${i + 1}`,
    url: done[i * 2].value.url,
    thumb: done[i * 2 + 1].value.url,
    w: p.w,
    h: p.h,
    status: 'pending'
  }));
}

async function removeFiles(urls) {
  const list = urls.filter(u => typeof u === 'string' && /^https?:\/\//.test(u));
  if (!list.length || !blobConfigured()) return true;
  try {
    const { del } = await import('@vercel/blob');
    await del(list);
    return true;
  } catch (e) {
    // The listing itself is already changed. The leftover files are named in the log so they can be removed by hand.
    console.error('blob delete failed', list.join(' '), e && e.message);
    return false;
  }
}

// Deletes the stored files behind these photos. Never throws.
export function removePhotos(photos) {
  return removeFiles((photos || []).flatMap(p => [p && p.url, p && p.thumb]));
}

// The photos on a stored listing, whatever shape it was saved in.
export function photosOf(listing) {
  return Array.isArray(listing && listing.photos)
    ? listing.photos.filter(p => p && typeof p.id === 'string' && /^https?:\/\//.test(String(p.url)) && /^https?:\/\//.test(String(p.thumb)))
    : [];
}

// What a buyer may see: photos that were kept, on a listing that was approved.
export function publicPhotos(listing) {
  if (!listing || listing.status !== 'approved') return [];
  return photosOf(listing).filter(p => p.status === 'approved').map(p => ({ url: p.url, thumb: p.thumb, w: p.w || null, h: p.h || null }));
}
