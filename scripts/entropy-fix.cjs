// Some Windows/OpenSSL setups throw ERR_OSSL_ENTROPY_SOURCE_STRENGTH_TOO_WEAK from
// crypto.randomFillSync, which crashes the WebAssembly build of esbuild at startup.
// esbuild only needs non-secret randomness, so fall back to Math.random in that case.
// This file is loaded with NODE_OPTIONS=--require=... (see package.json scripts).
const crypto = require('node:crypto');

const isEntropyError = (error) => Boolean(error) && (error.code === 'ERR_OSSL_ENTROPY_SOURCE_STRENGTH_TOO_WEAK' || /entropy/i.test(String(error.message)));
const fillWeak = (target) => {
  const bytes = new Uint8Array(target.buffer || target, target.byteOffset || 0, target.byteLength);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return target;
};

const originalFillSync = crypto.randomFillSync;
crypto.randomFillSync = function randomFillSync(target, ...rest) {
  try { return originalFillSync.call(this, target, ...rest); } catch (error) {
    if (isEntropyError(error)) return fillWeak(target);
    throw error;
  }
};

const originalRandomBytes = crypto.randomBytes;
crypto.randomBytes = function randomBytes(size, callback) {
  try { return originalRandomBytes.call(this, size, callback); } catch (error) {
    if (!isEntropyError(error) || typeof callback === 'function') throw error;
    return Buffer.from(fillWeak(new Uint8Array(size)));
  }
};
