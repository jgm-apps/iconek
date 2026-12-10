/** Points for the classroom tools, kept in this browser instead of on a server. */
import type { PointsBackend } from '../../client/src/tools/ClassTools';
import { newId, store } from './store';

export const localPoints: PointsBackend = {
  async load(classId) {
    const cls = (await store.classes()).find((c) => c.id === classId);
    const awards = await store.awards(classId);
    const students = (cls?.students ?? [])
      .map((s) => ({ id: s.id, name: s.name, points: awards.filter((a) => a.studentId === s.id).reduce((n, a) => n + a.points, 0) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const names = new Map((cls?.students ?? []).map((s) => [s.id, s.name]));
    const recent = [...awards]
      .reverse()
      .slice(0, 30)
      .map((a) => ({ id: a.id, name: names.get(a.studentId) ?? '?', points: a.points, reason: a.reason }));
    return { students, recent };
  },
  async award(classId, studentIds, points, reason) {
    const awards = await store.awards(classId);
    for (const id of new Set(studentIds)) awards.push({ id: newId(), studentId: id, points, reason, at: Date.now() });
    await store.saveAwards(classId, awards);
  },
  async undo(classId, awardId) {
    await store.saveAwards(
      classId,
      (await store.awards(classId)).filter((a) => a.id !== awardId),
    );
  },
  async reset(classId) {
    await store.saveAwards(classId, []);
  },
};
