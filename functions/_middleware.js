export async function onRequest(context) {
  const url = new URL(context.request.url);
  const method = context.request.method;
  if (url.hostname === 'kakiugoku.pages.dev' && (method === 'GET' || method === 'HEAD') && !url.pathname.startsWith('/api/')) {
    url.protocol = 'https:';
    url.hostname = 'kakiugoku.com';
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
