/**
 * Renders the in-app user manual to plain HTML for the downloadable PDF manuals.
 * Run with `npm run manual` (also part of `npm run build`). Output: server/assets/manual/articles.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { ARTICLES } from '../src/help/articles';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'server', 'assets', 'manual', 'articles.json');
const articles = ARTICLES.map((a) => ({ id: a.id, audience: a.audience, title: a.title, keywords: a.keywords, html: renderToStaticMarkup(<>{a.body}</>) }));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ articles }, null, 1) + '\n');
console.log(`Manual: ${articles.length} articles → ${path.relative(process.cwd(), out)}`);
