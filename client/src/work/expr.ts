/**
 * A small, safe maths expression reader for the graphing tool.
 * It never runs code: text is turned into a tree of numbers, x, operators and a fixed list of functions.
 * Supports + − × ÷ ^, brackets, implied multiplication (2x, 3(x+1), x sin x), pi, e and common functions.
 */

type Node =
  | { t: 'num'; v: number }
  | { t: 'x' }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Node; b: Node }
  | { t: 'fn'; f: string; a: Node };

const FNS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
};
const CONSTS: Record<string, number> = { pi: Math.PI, π: Math.PI, e: Math.E };

type Tok = { k: 'num'; v: number } | { k: 'id'; v: string } | { k: 'op'; v: string };

function tokenize(src: string): Tok[] {
  const s = src.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/²/g, '^2').replace(/³/g, '^3').toLowerCase();
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!m) throw new Error(`Unexpected "${c}"`);
      out.push({ k: 'num', v: Number(m[1]) });
      i += m[1].length;
      continue;
    }
    if (/[a-zπ]/.test(c)) {
      const m = /^[a-zπ]+/.exec(s.slice(i))![0];
      // Split runs like "xsinx" or "2pix" into known names and single letters.
      let j = 0;
      while (j < m.length) {
        const name = [...Object.keys(FNS), ...Object.keys(CONSTS)].sort((a, b) => b.length - a.length).find((n) => m.startsWith(n, j));
        if (name) {
          out.push({ k: 'id', v: name });
          j += name.length;
        } else if (m[j] === 'x' || m[j] === 'y') {
          out.push({ k: 'id', v: m[j] });
          j++;
        } else throw new Error(`Unknown name "${m.slice(j)}"`);
      }
      i += m.length;
      continue;
    }
    if ('+-*/^()'.includes(c)) {
      out.push({ k: 'op', v: c });
      i++;
      continue;
    }
    throw new Error(`Unexpected "${c}"`);
  }
  return out;
}

function parseTokens(toks: Tok[]): Node {
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.k === 'op' && peek()!.v === v;
  const startsFactor = () => {
    const t = peek();
    return !!t && (t.k === 'num' || t.k === 'id' || (t.k === 'op' && t.v === '('));
  };

  function expr(): Node {
    let a = term();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++].v as '+' | '-';
      a = { t: 'bin', op, a, b: term() };
    }
    return a;
  }
  function term(): Node {
    let a = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = toks[p++].v as '*' | '/';
        a = { t: 'bin', op, a, b: unary() };
      } else if (startsFactor()) a = { t: 'bin', op: '*', a, b: power() };
      else return a;
    }
  }
  function unary(): Node {
    if (isOp('-')) {
      p++;
      return { t: 'neg', a: unary() };
    }
    if (isOp('+')) {
      p++;
      return unary();
    }
    return power();
  }
  function power(): Node {
    const base = atom();
    if (isOp('^')) {
      p++;
      return { t: 'bin', op: '^', a: base, b: unary() };
    }
    return base;
  }
  function atom(): Node {
    const t = toks[p++];
    if (!t) throw new Error('The expression ends too early');
    if (t.k === 'num') return { t: 'num', v: t.v };
    if (t.k === 'op' && t.v === '(') {
      const e = expr();
      if (!isOp(')')) throw new Error('A bracket is not closed');
      p++;
      return e;
    }
    if (t.k === 'id') {
      if (t.v === 'x') return { t: 'x' };
      if (t.v in CONSTS) return { t: 'num', v: CONSTS[t.v] };
      if (t.v in FNS) {
        // sin(x), sin x, sin 2x
        const arg = isOp('(') ? atom() : power();
        return { t: 'fn', f: t.v, a: arg };
      }
      throw new Error(`Use x as the variable`);
    }
    throw new Error(`Unexpected "${t.v}"`);
  }

  const n = expr();
  if (p < toks.length) throw new Error(`Unexpected "${(toks[p] as { v: unknown }).v}"`);
  return n;
}

function evaluate(n: Node, x: number): number {
  switch (n.t) {
    case 'num':
      return n.v;
    case 'x':
      return x;
    case 'neg':
      return -evaluate(n.a, x);
    case 'fn':
      return FNS[n.f](evaluate(n.a, x));
    case 'bin': {
      const a = evaluate(n.a, x);
      const b = evaluate(n.b, x);
      switch (n.op) {
        case '+':
          return a + b;
        case '-':
          return a - b;
        case '*':
          return a * b;
        case '/':
          return a / b;
        case '^':
          return Math.pow(a, b);
      }
    }
  }
}

export type Compiled = { ok: true; f: (x: number) => number } | { ok: false; error: string };

/** Accepts "x^2 - 1", "y = 2x + 3" or "f(x) = sin x". */
export function compile(src: string): Compiled {
  let s = src.trim();
  const eq = /^(y|f\s*\(\s*x\s*\))\s*=/i.exec(s);
  if (eq) s = s.slice(eq[0].length);
  if (!s) return { ok: false, error: 'Type an expression, such as 2x + 1' };
  if (s.length > 120) return { ok: false, error: 'That expression is too long' };
  try {
    const tree = parseTokens(tokenize(s));
    return { ok: true, f: (x: number) => evaluate(tree, x) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Samples a function across [xmin, xmax] as path segments, breaking at gaps and jumps (e.g. tan x, 1/x). */
export function sample(f: (x: number) => number, xmin: number, xmax: number, ymin: number, ymax: number, steps = 400): [number, number][][] {
  const segs: [number, number][][] = [];
  let cur: [number, number][] = [];
  const span = ymax - ymin;
  let prev: number | null = null;
  for (let i = 0; i <= steps; i++) {
    const x = xmin + ((xmax - xmin) * i) / steps;
    const y = f(x);
    const bad = !Number.isFinite(y) || Math.abs(y - ymin) > span * 50;
    const jump = prev !== null && Math.abs(y - prev) > span * 2;
    if (bad || jump) {
      if (cur.length > 1) segs.push(cur);
      cur = [];
    }
    if (!bad) cur.push([x, y]);
    prev = bad ? null : y;
  }
  if (cur.length > 1) segs.push(cur);
  return segs;
}
