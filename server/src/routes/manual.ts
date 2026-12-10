import { Router } from 'express';
import type { AuthedRequest } from '../auth.js';
import { appVersion } from '../config.js';
import { getSetting, type DB } from '../db.js';
import { HttpError } from '../http.js';
import { manualPdf, type ManualAudience } from '../manual/pdf.js';

/** /api/manual/teacher.pdf, student.pdf, admin.pdf, all.pdf */
export function manualRoutes(db: DB) {
  const r = Router();
  const cache = new Map<string, Buffer>();
  r.get('/:file', async (req: AuthedRequest, res) => {
    const m = /^(teacher|student|admin|all)\.pdf$/.exec(String(req.params.file));
    if (!m) throw new HttpError(404, 'Manual not found.');
    const audience = m[1] as ManualAudience;
    // The student and teacher manuals can be shared freely; the administrator material needs an administrator.
    if (audience === 'admin' || audience === 'all') {
      if (req.user?.role !== 'admin') throw new HttpError(403, 'The administrator manual is available to administrators.');
    }
    const school = getSetting(db, 'school_name') || 'My School';
    const key = `${audience}|${school}`;
    let pdf = cache.get(key);
    if (!pdf) {
      pdf = await manualPdf(audience, school, appVersion());
      if (cache.size >= 8) cache.clear(); // the school was renamed several times
      cache.set(key, pdf);
    }
    const names: Record<ManualAudience, string> = { teacher: 'Teacher manual', student: 'Student manual', admin: 'Administrator manual', all: 'Complete user manual' };
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="Conek - ${names[audience]}.pdf"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(pdf);
  });
  return r;
}
