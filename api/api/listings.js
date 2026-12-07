// api/listings.js: approved community listings for PartHunter (Vercel function)
// Only listings approved on /api/moderate appear here. Pending ones never do.
import { configured, loadListings } from './_db.js';
import { publicListing } from './_listing.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!configured) {
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json({ products: [], note: 'storage not configured' });
  }

  try {
    const all = await loadListings('listings:approved');
    const products = all.filter(l => l && l.status === 'approved').map(publicListing);
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json({ products });
  } catch (e) {
    // The detail goes to the server log. A failed read is never kept by the CDN.
    console.error('listings error', e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ products: [], error: 'Listings could not be read.' });
  }
}
