// Small build-time vector illustrations. Keep the labels in HTML so they
// stay readable at every resolution and the artwork can remain decorative.
const repeat = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('');
const block = (x, y, size, depth, hot = false) => `<g transform="translate(${x} ${y})">
  <g class="block${hot ? ' hot' : ''}" stroke-linejoin="round">
    <path d="M-${size} 0 0 ${size/2}V${size/2+depth}L-${size} ${depth}Z" fill="${hot ? '#1851df' : '#0e2667'}"/>
    <path d="M${size} 0 0 ${size/2}V${size/2+depth}L${size} ${depth}Z" fill="${hot ? '#247dff' : '#123384'}"/>
    <path class="block-lid" d="M-${size} 0 0 -${size/2} ${size} 0 0 ${size/2}Z"/>
  </g></g>`;

const scenes = {
  catalog: () => repeat(9, i => {
    const row = Math.floor(i / 3), col = i % 3;
    return block(200 + (col - row) * 48, 54 + (col + row) * 22 - (i === 4 ? 27 : 0), 42, 17, i === 4 || i === 6);
  }),
  editors: () => `<g transform="translate(96 54) skewY(-14)">
    ${repeat(3, i => `<g transform="translate(${i * 21} ${i * 13})">
      <rect width="166" height="96" rx="7" class="sheet" opacity="${.45 + i * .27}"/>
      <path d="M0 18h166M9 9h18" stroke="#7ebaff"/></g>`)}
    <g stroke-linecap="round" stroke-width="4" class="details">
      <path d="M62 66h32m12 0h40m-84 15h61m-61 30h98" stroke="#89baff"/>
      <path d="M62 96h96" stroke="#d7efff" class="hot"/></g>
    <path class="pointer hot" fill="#d2f1ff" stroke="#549aff" stroke-width="2" d="M165 90l33 26-17 1-10 15z"/></g>`,
  'data-tables': () => `<g transform="translate(78 79) skewY(-13)">
    <rect width="145" height="96" rx="8" class="sheet"/><path d="M0 22h145M0 40h145M0 58h145M0 76h145M40 0v96M93 0v96" stroke="#4383ff"/>
    <path d="M10 12h19m25 0h22M10 31h10" stroke="#aad6ff" stroke-width="3" stroke-linecap="round"/></g>
    ${repeat(5, i => block(195 + i * 27, 129 - 5 * i - [28, 49, 34, 69, 87][i], 13, [28, 49, 34, 69, 87][i], i === 1 || i === 4))}`,
  analytics: () => `<g transform="translate(89 45) skewY(-8)">
    ${repeat(4, i => `<g transform="translate(0 ${i * 31})">
      <rect width="180" height="24" rx="6" class="sheet"/>
      <path d="M15 12h7m14 0h${64 + (i % 3) * 23}" stroke="#87bfff" stroke-width="4" stroke-linecap="round" opacity=".7"/></g>`)}
    <path d="M12 74h51" stroke="#e6faff" stroke-width="5" class="hot" stroke-linecap="round"/></g>
    <g class="pointer"><path d="M276 114l33 33" stroke="#4d91ff" stroke-linecap="round" stroke-width="15"/>
    <circle cx="243" cy="83" r="48" fill="#0f3783" fill-opacity=".76" stroke="#65b5ff" stroke-width="5"/>
    <circle class="hot" cx="243" cy="83" r="46" stroke="#addfff" stroke-width="2"/>
    <path d="M218 78h47m-47 17h30" stroke-linecap="round" stroke="#eafaff" stroke-width="6"/></g>`,
  graphs: () => {
    const nodes = [[83,96], [141,52], [210,93], [242,35], [153,147], [269,143], [316,75]];
    const edges = [[0,1], [0,4], [1,2], [1,3], [2,3], [2,4], [2,5], [3,6], [4,5], [5,6]];
    return edges.map(([a, b]) => `<path class="edge" stroke="#538eff" d="M${nodes[a]}L${nodes[b]}"/>`).join('')
      + nodes.map(([x,y], i) => block(x, y - 7, i === 2 ? 30 : 19, i === 2 ? 23 : 14, i === 2 || i === 6)).join('');
  },
  simulations: () => {
    const point = (i, j) => {
      const h = 88 * Math.exp(-((i - 16) ** 2 + (j - 10) ** 2) / 28)
        + 45 * Math.exp(-((i - 7) ** 2 + (j - 13) ** 2) / 27);
      return `${200 + (i - j) * 6.5} ${Math.round(63 + (i + j) * 2.36 - h)}`;
    };
    return `<g class="terrain">${repeat(25, j => {
      const front = repeat(25, i => point(i,j) + ' ');
      const back = repeat(25, i => point(24-i, j + 1) + ' ');
      return `<path d="M${front}L${back}Z" stroke="#3678fe" fill="#0e2768" stroke-width=".8"/>`;
    })}${repeat(25, i => `<path stroke="#7abaff" stroke-width=".65" d="M${repeat(26, j => point(i, j) + ' ')}"/>`)}
    <circle class="hot" cx="239" cy="36" r="4" fill="#ceefff" stroke="#509cff"/></g>`;
  },
};

export function illustration(name) {
  return `<svg class="artwork" viewBox="0 0 400 190" aria-hidden="true" fill="none" stroke-width="1.25">
    <defs>
      <linearGradient id="sheet-${name}" x2="1" y2="1">
        <stop stop-color="#2458bc"/><stop offset=".46" stop-color="#132d77"/><stop offset="1" stop-color="#0a173e"/>
      </linearGradient>
      <linearGradient id="lit-${name}" x2="1" y2="1">
        <stop stop-color="#cefbff"/><stop offset=".45" stop-color="#58b3ff"/><stop offset="1" stop-color="#174fff"/>
      </linearGradient>
    </defs>
    <g style="--sheet:url(#sheet-${name});--lit:url(#lit-${name})">${scenes[name]()}</g>
  </svg>`;
}
