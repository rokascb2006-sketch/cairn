// Serverless "sync by link": the whole trip is packed into a URL fragment. Opening it merges.
const b64 = {
  enc: (bytes) => { let s = ''; bytes.forEach((b) => (s += String.fromCharCode(b))); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec: (str) => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); },
};
async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
export async function encodeTrip(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream !== 'undefined') return 'z.' + b64.enc(await pipe(bytes, new CompressionStream('deflate')));
  return 'j.' + b64.enc(bytes);
}
export async function decodeTrip(code) {
  const c = code.trim().replace(/^.*#sync=/, '');
  const kind = c.slice(0, 2);
  let bytes = b64.dec(c.slice(2));
  if (kind === 'z.') bytes = await pipe(bytes, new DecompressionStream('deflate'));
  else if (kind !== 'j.') throw new Error('Not a Cairn link');
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (!data?.trip?.id || !Array.isArray(data.people)) throw new Error('Not a Cairn trip');
  return data;
}
