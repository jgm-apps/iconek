import { describe, expect, it } from 'vitest';
import type { Question } from '../store';
import { mark, normalise, points, questionTemplate, streakBonus, tally, validQuestion } from './marking';

const q = (over: Partial<Question>): Question => ({ id: 'q', type: 'mc', prompt: 'Q?', choices: ['a', 'b', 'c', 'd'], correct: [1], time: 20, ...over }) as Question;

describe('mark', () => {
  it('marks single and multiple correct choices', () => {
    expect(mark(q({}), '1')).toBe(true);
    expect(mark(q({}), '2')).toBe(false);
    expect(mark(q({ correct: [0, 2] }), '2,0')).toBe(true);
    expect(mark(q({ correct: [0, 2] }), '0')).toBe(false);
    expect(mark(q({ correct: [0, 2] }), '0,1,2')).toBe(false);
  });
  it('returns null for polls and unmarked short answers', () => {
    expect(mark(q({ type: 'poll', correct: [] }), '1')).toBeNull();
    expect(mark(q({ type: 'short', choices: [], correct: [] }), 'anything')).toBeNull();
  });
  it('compares short answers ignoring case, spaces and punctuation', () => {
    const s = q({ type: 'short', choices: [], correct: [], accept: ['Evaporation', 'water vapour'] });
    expect(mark(s, '  evaporation! ')).toBe(true);
    expect(mark(s, 'Water   Vapour.')).toBe(true);
    expect(mark(s, 'condensation')).toBe(false);
    expect(normalise('“Hello,”  World')).toBe('hello world');
  });
  it('ignores junk values', () => {
    expect(mark(q({}), 'abc')).toBe(false);
  });
});

describe('tally', () => {
  it('counts each choice and ignores out-of-range values', () => {
    expect(tally(q({}), ['1', '1', '3', '9', 'x', '0,1'])).toEqual([1, 3, 0, 1]);
  });
});

describe('quiz points', () => {
  it('gives 1000 at once, 500 at the buzzer and 0 when wrong', () => {
    expect(points(true, 0, 20)).toBe(1000);
    expect(points(true, 10_000, 20)).toBe(750);
    expect(points(true, 20_000, 20)).toBe(500);
    expect(points(true, 99_000, 20)).toBe(500);
    expect(points(false, 0, 20)).toBe(0);
    expect(points(null, 0, 20)).toBe(0);
  });
  it('adds a streak bonus from the 2nd right answer, capped at 500', () => {
    expect(streakBonus(1)).toBe(0);
    expect(streakBonus(2)).toBe(100);
    expect(streakBonus(4)).toBe(300);
    expect(streakBonus(20)).toBe(500);
  });
});

describe('question checks', () => {
  it('builds templates', () => {
    expect(questionTemplate('tf')).toEqual({ choices: ['True', 'False'], correct: [0] });
    expect(questionTemplate('poll').correct).toEqual([]);
  });
  it('explains what is missing', () => {
    expect(validQuestion(q({ prompt: ' ' }))).toMatch(/Type the question/);
    expect(validQuestion(q({ choices: ['a', '', '', ''] }))).toMatch(/two choices/);
    expect(validQuestion(q({ correct: [3], choices: ['a', 'b', 'c', ''] }))).toMatch(/Tick/);
    expect(validQuestion(q({}))).toBeNull();
  });
});
