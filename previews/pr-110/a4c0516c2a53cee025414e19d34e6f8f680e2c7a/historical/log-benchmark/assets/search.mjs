export function validateSearchIndex(value) {
  if (!Array.isArray(value) || !value.every(entry => entry &&
    (entry.keywords === undefined || typeof entry.keywords === 'string') &&
    ['title', 'heading', 'context', 'description', 'route', 'text'].every(key => typeof entry[key] === 'string') &&
    /^docs\/[a-z0-9-]+\/(?:#[\p{L}\p{N}\p{M}_-]*)?$/u.test(entry.route))) {
    throw new Error('Search index has an unsupported format');
  }
  return value;
}

/** Pure local ranking: queries are text, never regular expressions or HTML. */
export function findResults(entries, query, limit = 8) {
  // Accept the same spelling developers copy from code, e.g. .getView().
  // Keep punctuation in other queries literal (including Node.js and C++).
  const words = query.trim().toLowerCase().slice(0, 150).split(/\s+/).filter(Boolean);
  const terms = [...new Set(words.map(word => word.replace(/^\.?(\w+)(?:\(\))?$/, '$1')))];
  const matches = entries.map(entry => {
    if (!terms.length) return { ...entry, score: entry.heading ? -1 : 0 };
    const keywords = (entry.keywords ?? '').split(' ');
    const heading = entry.heading.toLowerCase(), title = entry.title.toLowerCase();
    const context = entry.context.toLowerCase();
    const body = (entry.text + (entry.heading ? '' : ' ' + entry.description)).toLowerCase();
    // A title match leads to its guide. Include a subsection only when it
    // contributes a match of its own, so long reports cannot fill the list.
    const sectionHit = term => keywords.includes(term) || heading.includes(term) || context.includes(term) || body.includes(term);
    if (heading && !terms.some(sectionHit)) return { ...entry, score: -1 };
    let score = 0;
    for (const term of terms) {
      if (keywords.includes(term)) score += 60;
      else if (heading.includes(term)) score += 30;
      else if (!heading && title.includes(term)) score += 15;
      else if (context.includes(term)) score += 8;
      else if (body.includes(term) || title.includes(term)) score++;
      else { score = -1; break; }
    }
    return { ...entry, score };
  }).filter(entry => entry.score >= 0).sort((a, b) => b.score - a.score);
  return { results: matches.slice(0, limit), total: matches.length, terms };
}

export function resultSnippet(entry, terms, length = 190) {
  const text = (entry.text || entry.description).replace(/\s+/g, ' ').trim();
  const folded = text.toLowerCase();
  const hits = terms.map(term => folded.indexOf(term)).filter(index => index >= 0);
  const start = hits.length ? Math.max(0, Math.min(...hits) - 55) : 0;
  const end = Math.min(text.length, start + length);
  return `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}
