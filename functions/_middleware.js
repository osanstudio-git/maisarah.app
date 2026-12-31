/**
 * Runs on Cloudflare before a page is sent, only for the public addresses listed in public/_routes.json.
 * WhatsApp and other apps read the page's name without running its code, so on club.maisarah.net
 * the Club's name, text and icon name are written into the page here. Old Club links on the app address
 * show the Club's name too; its other pages are left as they are.
 */
const TITLE = 'Maisarah Business Club | نادي ميسرة للأعمال';
const TEXT = 'Business Support | Tax Updates | Networking';

// public/_headers does not reach pages that pass through here: keep the two the same
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "frame-ancestors 'self'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const content = value => ({ element: el => { el.setAttribute('content', value); } });

export async function onRequest(context) {
  context.passThroughOnException(); // any problem here: the normal page is sent
  const url = new URL(context.request.url);
  let page = await context.next();
  // Every address opens the same page file (public/_redirects)
  if (page.status === 404) page = await context.env.ASSETS.fetch(new URL('/', url));

  const response = new Response(page.body, page);
  for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
  const isClubSite = url.hostname.startsWith('club.');
  const isClubLink = isClubSite || /^\/(business-club|club\/card)(\/|$)/.test(url.pathname);
  if (!isClubLink || !(page.headers.get('Content-Type') || '').includes('text/html')) return response;

  const rewriter = new HTMLRewriter()
    .on('title', { element: el => { el.setInnerContent(TITLE); } })
    .on('meta[name="description"]', content(TEXT))
    .on('meta[property="og:title"]', content(TITLE))
    .on('meta[property="og:description"]', content(TEXT))
    .on('meta[property="og:site_name"]', content('Maisarah Business Club'))
    .on('meta[property="og:image"]', content(`${url.origin}/share.jpg`));
  if (isClubSite) {
    // Installed from here, the app is the Club's own
    rewriter
      .on('meta[name="apple-mobile-web-app-title"]', content('Maisarah Club'))
      .on('link[rel="manifest"]', { element: el => { el.setAttribute('href', '/club.webmanifest'); } });
  }
  return rewriter.transform(response);
}
