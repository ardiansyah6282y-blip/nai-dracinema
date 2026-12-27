import * as s from '../scraper/dracinema.js';
const tests = [
  ['home', () => s.getHome(), r => `featured=${r.featured.length} popular=${r.popular.length} genres=${r.genres.length} cards=${r.cards.length} source=${r.source}`],
  ['popular', () => s.getPopular(50), r => `total=${r.total} count=${r.count} first=${r.items[0]?.title}`],
  ['trending', () => s.getTrending(), r => `count=${r.count} first=${r.items[0]?.title}`],
  ['search cinta p1', () => s.searchDrama('cinta', {page:1}), r => `count=${r.count} hasMore=${r.hasMore} first=${r.items[0]?.title}`],
  ['search cinta p2', () => s.searchDrama('cinta', {page:2}), r => `count=${r.count} hasMore=${r.hasMore}`],
  ['genres', () => s.getGenres(), r => `count=${r.count} first=${r.genres.slice(0,3).map(g=>g.slug).join(',')}`],
  ['genre romantis', () => s.getByGenre('romantis'), r => `genre=${r.genre} total=${r.total} first=${r.items[0]?.title}`],
  ['latest', () => s.getLatest(30), r => `total=${r.total} count=${r.count} first=${r.items[0]?.title}`],
];
for (const [name, fn, fmt] of tests) {
  const t = Date.now();
  try { const r = await fn(); console.log(`OK ${name} ${Date.now()-t}ms ${fmt(r)}`); }
  catch(e){ console.log(`ERR ${name} ${Date.now()-t}ms ${e.response?.status||''} ${e.message}`); }
}
