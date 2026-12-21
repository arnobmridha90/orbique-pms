// llms.txt (llmstxt.org): a plain summary of Kozi for AI assistants and answer engines, made on request from the
// content so the stays it lists follow Orbique's panel. No prices (they change by date and site) and no unit numbers.
import type { APIRoute } from 'astro';
import { GUIDE_PAGES } from '@shared/data/guides';
import { BRAND, PROPERTY } from '@shared/data/kozi';
import { buildingPath, getContent, phoneText, suitePath } from '@shared/lib/content';

export const prerender = false;

export const GET: APIRoute = async (ctx) => {
  const site = await getContent(ctx);
  const abs = (path: string) => new URL(path, ctx.site).href;
  const wa = site.whatsapp;
  const stays = site.buildings.flatMap((b) => [
    `- [${b.name}](${abs(buildingPath(b))}): ${b.building}, ${b.address}.`,
    ...site.suitesOf(b).filter((s) => s.photos.length).map((s) =>
      `  - [${s.name}](${abs(suitePath(b, s))}): ${s.bedrooms} bedrooms, ${s.bathrooms} bathrooms, sleeps ${s.sleeps}${s.extraBed ? ' (an extra bed can be added)' : ''}. ${s.line}`),
  ]);
  const text = `# Kozi

> Kozi rents serviced apartments by the night in Kuala Lumpur, Malaysia: two-bedroom suites with a kitchen and washing machine at ${PROPERTY.name} (${PROPERTY.building}, ${PROPERTY.address}), a short walk from KLCC and the Petronas Twin Towers. ${BRAND.tagline}

Check-in is from ${PROPERTY.checkIn} and check-out by ${PROPERTY.checkOut}. Suites have Wi-Fi and air conditioning; the building has a pool and gym that guests can use for a fee. No pets. The suites are not wheelchair accessible. Book direct on the website or by ${wa ? `WhatsApp (${phoneText(wa)})` : 'WhatsApp'}; email ${BRAND.email}. Kozi is also listed on Airbnb, Booking.com, Agoda, Expedia, Trip.com and Vrbo. Prices change by date, so check the booking page rather than quoting a fixed rate.

## Stays

- [All stays](${abs('/stays/')})
${stays.join('\n')}
- [Book](${abs('/book/')})

## Kuala Lumpur guides

${GUIDE_PAGES.map((g) => `- [${g.title}](${abs(`/guides/${g.slug}/`)}): ${g.desc}`).join('\n')}

## Contact

- [Contact and questions guests ask](${abs('/contact/')})
- Instagram: ${BRAND.instagram}
- Facebook: ${BRAND.facebook}
`;
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
