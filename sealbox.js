// libsodium "sealed box" (crypto_box_seal), as GitHub requires for Actions secrets.
// X25519 comes from WebCrypto; HSalsa20/XSalsa20, Poly1305 and BLAKE2b are small pure-JS versions.
// Lets the Worker set a GitHub secret without the secret ever leaving the Worker.

const rotl = (v, c) => (v << c) | (v >>> (32 - c));
function salsaCore(inp, rounds, hsalsa) {
  const x = inp.slice();
  for (let i = 0; i < rounds; i += 2) {
    x[4] ^= rotl(x[0] + x[12], 7); x[8] ^= rotl(x[4] + x[0], 9); x[12] ^= rotl(x[8] + x[4], 13); x[0] ^= rotl(x[12] + x[8], 18);
    x[9] ^= rotl(x[5] + x[1], 7); x[13] ^= rotl(x[9] + x[5], 9); x[1] ^= rotl(x[13] + x[9], 13); x[5] ^= rotl(x[1] + x[13], 18);
    x[14] ^= rotl(x[10] + x[6], 7); x[2] ^= rotl(x[14] + x[10], 9); x[6] ^= rotl(x[2] + x[14], 13); x[10] ^= rotl(x[6] + x[2], 18);
    x[3] ^= rotl(x[15] + x[11], 7); x[7] ^= rotl(x[3] + x[15], 9); x[11] ^= rotl(x[7] + x[3], 13); x[15] ^= rotl(x[11] + x[7], 18);
    x[1] ^= rotl(x[0] + x[3], 7); x[2] ^= rotl(x[1] + x[0], 9); x[3] ^= rotl(x[2] + x[1], 13); x[0] ^= rotl(x[3] + x[2], 18);
    x[6] ^= rotl(x[5] + x[4], 7); x[7] ^= rotl(x[6] + x[5], 9); x[4] ^= rotl(x[7] + x[6], 13); x[5] ^= rotl(x[4] + x[7], 18);
    x[11] ^= rotl(x[10] + x[9], 7); x[8] ^= rotl(x[11] + x[10], 9); x[9] ^= rotl(x[8] + x[11], 13); x[10] ^= rotl(x[9] + x[8], 18);
    x[12] ^= rotl(x[15] + x[14], 7); x[13] ^= rotl(x[12] + x[15], 9); x[14] ^= rotl(x[13] + x[12], 13); x[15] ^= rotl(x[14] + x[13], 18);
  }
  if (hsalsa) return [x[0], x[5], x[10], x[15], x[6], x[7], x[8], x[9]];
  return x.map((v, i) => (v + inp[i]) | 0);
}
const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574];
const words = (b, o, n) => { const dv = new DataView(b.buffer, b.byteOffset); return Array.from({ length: n }, (_, i) => dv.getUint32(o + 4 * i, true)); };
const bytes = w => { const o = new Uint8Array(w.length * 4), dv = new DataView(o.buffer); w.forEach((v, i) => dv.setUint32(4 * i, v >>> 0, true)); return o; };
function state(key, n16) { // key: 8 words, n16: 4 words
  return [SIGMA[0], key[0], key[1], key[2], key[3], SIGMA[1], n16[0], n16[1], n16[2], n16[3], SIGMA[2], key[4], key[5], key[6], key[7], SIGMA[3]];
}
const hsalsa20 = (key32, n16) => bytes(salsaCore(state(words(key32, 0, 8), words(n16, 0, 4)), 20, true));
function xsalsa20Xor(key32, nonce24, msg) { // XSalsa20 stream XOR, counter from 0
  const sub = words(hsalsa20(key32, nonce24.subarray(0, 16)), 0, 8), n = words(nonce24, 16, 2);
  const out = new Uint8Array(msg.length);
  for (let blk = 0, o = 0; o < msg.length; blk++, o += 64) {
    const ks = bytes(salsaCore(state(sub, [n[0], n[1], blk >>> 0, Math.floor(blk / 4294967296)]), 20, false));
    for (let i = 0; i < 64 && o + i < msg.length; i++) out[o + i] = msg[o + i] ^ ks[i];
  }
  return out;
}
const leNum = b => { let r = 0n; for (let i = b.length - 1; i >= 0; i--) r = (r << 8n) | BigInt(b[i]); return r; };
function poly1305(key32, msg) {
  const P = (1n << 130n) - 5n;
  const r = leNum(key32.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, s = leNum(key32.subarray(16, 32));
  let h = 0n;
  for (let i = 0; i < msg.length; i += 16) {
    const c = msg.subarray(i, i + 16);
    h = ((h + leNum(c) + (1n << BigInt(8 * c.length))) * r) % P;
  }
  h = (h + s) & ((1n << 128n) - 1n);
  const t = new Uint8Array(16); for (let i = 0; i < 16; i++) { t[i] = Number(h & 255n); h >>= 8n; }
  return t;
}
function blake2b(input, outlen) {
  const M64 = (1n << 64n) - 1n;
  const IV = [0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n, 0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n];
  const S = [[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],[14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],[11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],[7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],[9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],[2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],[12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],[13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],[6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],[10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0]];
  const ror = (x, n) => ((x >> n) | (x << (64n - n))) & M64;
  const h = IV.slice(); h[0] ^= 0x01010000n ^ BigInt(outlen);
  const blocks = Math.max(1, Math.ceil(input.length / 128));
  for (let b = 0; b < blocks; b++) {
    const chunk = new Uint8Array(128); chunk.set(input.subarray(b * 128, b * 128 + 128));
    const m = Array.from({ length: 16 }, (_, i) => leNum(chunk.subarray(8 * i, 8 * i + 8)));
    const last = b === blocks - 1, t = BigInt(last ? input.length : (b + 1) * 128);
    const v = [...h, ...IV]; v[12] ^= t & M64; v[13] ^= t >> 64n; if (last) v[14] ^= M64;
    const G = (a, bb, c, d, x, y) => {
      v[a] = (v[a] + v[bb] + x) & M64; v[d] = ror(v[d] ^ v[a], 32n); v[c] = (v[c] + v[d]) & M64; v[bb] = ror(v[bb] ^ v[c], 24n);
      v[a] = (v[a] + v[bb] + y) & M64; v[d] = ror(v[d] ^ v[a], 16n); v[c] = (v[c] + v[d]) & M64; v[bb] = ror(v[bb] ^ v[c], 63n);
    };
    for (let r = 0; r < 12; r++) {
      const s = S[r % 10];
      G(0, 4, 8, 12, m[s[0]], m[s[1]]); G(1, 5, 9, 13, m[s[2]], m[s[3]]); G(2, 6, 10, 14, m[s[4]], m[s[5]]); G(3, 7, 11, 15, m[s[6]], m[s[7]]);
      G(0, 5, 10, 15, m[s[8]], m[s[9]]); G(1, 6, 11, 12, m[s[10]], m[s[11]]); G(2, 7, 8, 13, m[s[12]], m[s[13]]); G(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = new Uint8Array(64);
  h.forEach((w, i) => { for (let k = 0; k < 8; k++) out[8 * i + k] = Number((w >> BigInt(8 * k)) & 255n); });
  return out.slice(0, outlen);
}
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = u => { let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); };

/** Seal `message` (string) for the base64 X25519 public key `pkB64`; returns base64, like libsodium. */
export async function sealBox(pkB64, message) {
  const pk = b64d(pkB64);
  const eph = await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
  const epk = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const peer = await crypto.subtle.importKey('raw', pk, { name: 'X25519' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'X25519', public: peer }, eph.privateKey, 256));
  const k = hsalsa20(shared, new Uint8Array(16));
  const nin = new Uint8Array(64); nin.set(epk); nin.set(pk, 32);
  const nonce = blake2b(nin, 24);
  const m = new TextEncoder().encode(message);
  const stream = xsalsa20Xor(k, nonce, new Uint8Array(32 + m.length).fill(0).map((_, i) => i < 32 ? 0 : m[i - 32]));
  const c = stream.subarray(32), tag = poly1305(stream.subarray(0, 32), c);
  const out = new Uint8Array(32 + 16 + c.length); out.set(epk); out.set(tag, 32); out.set(c, 48);
  return b64e(out);
}
