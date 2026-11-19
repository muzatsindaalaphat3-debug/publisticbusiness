const zlib = require('zlib');

const COMPRESSIBLE_TYPE = /^(?:text\/|application\/(?:javascript|json|xml|manifest\+json|ld\+json|x-javascript))/i;

function acceptsGzip(req) {
  return /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
}

function canCompress(req, res) {
  if (req.method === 'HEAD') return false;
  if (res.statusCode < 200 || res.statusCode >= 300 || res.statusCode === 204 || res.statusCode === 206) return false;
  if (!acceptsGzip(req)) return false;
  if (res.getHeader('Content-Encoding')) return false;
  if (/no-transform/i.test(String(res.getHeader('Cache-Control') || ''))) return false;
  const type = String(res.getHeader('Content-Type') || '');
  if (/text\/event-stream/i.test(type)) return false;
  return COMPRESSIBLE_TYPE.test(type);
}

function toBuffer(chunk, encoding) {
  if (!chunk) return Buffer.alloc(0);
  if (Buffer.isBuffer(chunk)) return chunk;
  return Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8');
}

function compression(req, res, next) {
  if (!acceptsGzip(req) || req.method === 'HEAD') return next();

  const originalWrite = res.write;
  const originalEnd = res.end;
  const chunks = [];
  let finished = false;

  res.write = function write(chunk, encoding, callback) {
    if (chunk) chunks.push(toBuffer(chunk, encoding));
    if (typeof encoding === 'function') encoding();
    else if (typeof callback === 'function') callback();
    return true;
  };

  res.end = function end(chunk, encoding, callback) {
    if (finished) return res;
    finished = true;

    if (chunk) chunks.push(toBuffer(chunk, encoding));
    const done = typeof encoding === 'function'
      ? encoding
      : (typeof callback === 'function' ? callback : null);
    const body = Buffer.concat(chunks);

    function finish(buffer) {
      originalWrite.call(res, buffer);
      if (done) originalEnd.call(res, done);
      else originalEnd.call(res);
    }

    if (!canCompress(req, res)) {
      finish(body);
      return res;
    }

    zlib.gzip(body, { level: zlib.constants.Z_BEST_SPEED }, (error, gzipped) => {
      if (!error && gzipped.length < body.length) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        finish(gzipped);
      } else {
        finish(body);
      }
    });

    return res;
  };

  next();
}

module.exports = compression;
