const encoder = new TextEncoder();
const blockSize = 512;
async function hash(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
}
// Match the replay's JSON equality, including undefined versus null at the top level.
const json = value => value === undefined ? 'undefined' : JSON.stringify(value);
export async function captureReply(reply) {
  const { step, revision, size, indexRows, points, selected, visible } = reply;
  if (visible !== null && !Array.isArray(visible)) throw new TypeError('invalid visible output');
  const blocks = [];
  if (visible !== null) {
    for (let start = 0; start < visible.length; start += blockSize) {
      blocks.push(await hash(json(visible.slice(start, start + blockSize))));
    }
  }
  return {
    step, revision, size, indexRows,
    pointsDigest: await hash(json(points)),
    selectedDigest: await hash(json(selected)),
    visibleCount: visible === null ? null : visible.length,
    visibleDigest: await hash(json(blocks)),
  };
}
