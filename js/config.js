/* Public client configuration only. Never put service-account keys or client secrets here.
 * Production Firebase: enable Email/Password + Google providers and authorize your domain.
 * For Supabase, replace SemStackAuth's provider methods with the official Supabase Auth SDK;
 * use its public anon key and RLS for server data. Browser profiles are not a server access boundary.
 */
const config = globalThis.SEMSTACK_CONFIG || {
  auth: { provider: 'demo', firebase: null },
  pdf: {
    moduleUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
    workerUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'
  }
};

export default config;
