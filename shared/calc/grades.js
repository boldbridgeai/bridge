// Grades: GPA (unweighted, weighted for honours and AP or IB classes, cumulative), SGPA to CGPA, a
// grade from weighted parts, what a final exam needs, a test's grade, and CGPA, percentages and GPA
// turned into each other (by the common conventions, which the result names: a school's own scale wins).
import { tx, norm, shown, upTo, pct, result, why, F, N, Need, plainNumber, roundTo } from './num.js'

// The 4.0 scale most US schools use (A+ counted as 4.0; some give 4.3).
export const POINTS = { 'a+': 4, a: 4, 'a-': 3.7, 'b+': 3.3, b: 3, 'b-': 2.7, 'c+': 2.3, c: 2, 'c-': 1.7, 'd+': 1.3, d: 1, 'd-': 0.7, f: 0, e: 0 }
// A percentage as its letter and points.
const BANDS = [[97, 'A+', 4], [93, 'A', 4], [90, 'A-', 3.7], [87, 'B+', 3.3], [83, 'B', 3], [80, 'B-', 2.7], [77, 'C+', 2.3], [73, 'C', 2], [70, 'C-', 1.7], [67, 'D+', 1.3], [65, 'D', 1], [0, 'F', 0]]
export const letterOf = (p) => BANDS.find(([lo]) => p >= lo)
const BONUS = { regular: 0, '': 0, honors: 0.5, honours: 0.5, h: 0.5, ap: 1, ib: 1, 'dual enrollment': 1 }

// "A 3, B+ 4, A- 3": [{ grade, points, credits, level }]
function courses(text, { weighted = false } = {}) {
  const out = []
  for (const [i, raw] of String(text).split(/\n|,|;/).map((s) => s.trim()).filter(Boolean).entries()) {
    const m = /^(?:(.*?)[:\s]+)??([a-f][+-]?|\d+(?:\.\d+)?)\s*(?:[x×*@]|for|with)?\s*(\d+(?:\.\d+)?)?\s*(?:credits?|cr|hours?|units?)?\s*(honou?rs|h|ap|ib)?$/i.exec(raw)
    if (!m) throw new Need(tx('Course {n}: a grade and its credits, like A 3 or B+ 4.'), { n: i + 1 })
    const g = m[2].toLowerCase()
    const points = POINTS[g] ?? (Number(g) <= 4.5 ? Number(g) : null)
    if (points == null) throw new Need(tx('Course {n}: {grade} isn\'t a grade on the 4.0 scale.'), { n: i + 1, grade: m[2] })
    const level = (m[4] || '').toLowerCase()
    out.push({ grade: m[2].toUpperCase(), points: points + (weighted && points > 0 ? BONUS[level] || 0 : 0), credits: m[3] ? Number(m[3]) : 1, level })
  }
  if (!out.length) throw new Need(tx('Add your courses: a grade and its credits on each line.'))
  return out
}
const gpaOf = (list) => { const c = list.reduce((s, x) => s + x.credits, 0); return { gpa: c ? list.reduce((s, x) => s + x.points * x.credits, 0) / c : 0, credits: c } }

export const CALCS = [
  {
    id: 'gpa', mode: 'grades', name: tx('GPA'), about: tx('Your grade point average on the 4.0 scale, from each course\'s grade and credits.'),
    covers: ['GPA Calculator', 'College GPA Calculator', 'High School GPA Calculator'],
    fields: [F.lines('courses', tx('Courses: grade and credits'), 'A 3\nB+ 4\nA- 3', { placeholder: tx('One a line: A 3') })],
    examples: ['gpa A 3, B+ 4, A- 3'],
    read(line) { const m = /^(?:gpa|grade point average)(?: of)?:? (.+)$/i.exec(String(line).trim()); return m && !/weighted|cumulative|cgpa|sgpa|%|percent/i.test(line) ? { courses: m[1] } : null },
    solve(v, { locale: L }) {
      const list = courses(v.courses)
      const { gpa, credits } = gpaOf(list)
      return result({ answer: upTo(gpa, 2, L), value: roundTo(gpa, 2), line: `GPA ${upTo(gpa, 2, L)} over ${shown(credits, L)} credits`, rows: [[tx('Credits'), shown(credits, L)], [tx('Grade points'), upTo(gpa * credits, 2, L)], [tx('Scale'), tx('A 4.0, A− 3.7, B+ 3.3… (A+ as 4.0)')]] })
    },
  },
  {
    id: 'weighted-gpa', mode: 'grades', name: tx('Weighted GPA'), about: tx('GPA with honours classes worth half a point more and AP or IB classes a whole point more.'),
    covers: ['Weighted GPA Calculator'],
    fields: [F.lines('courses', tx('Courses: grade, credits, level'), 'A 1 AP\nB+ 1 honors\nA- 1', { placeholder: tx('One a line: A 1 AP') })],
    examples: ['weighted gpa A 1 AP, B+ 1 honors, A- 1'],
    read(line) { const m = /^weighted gpa:? (.+)$/i.exec(String(line).trim()); return m ? { courses: m[1] } : null },
    solve(v, { locale: L }) {
      const w = gpaOf(courses(v.courses, { weighted: true })), u = gpaOf(courses(v.courses))
      return result({ answer: upTo(w.gpa, 2, L), value: roundTo(w.gpa, 2), line: `Weighted GPA ${upTo(w.gpa, 2, L)} (unweighted ${upTo(u.gpa, 2, L)})`, rows: [[tx('Unweighted'), upTo(u.gpa, 2, L)], [tx('Points added'), tx('honours +0.5, AP and IB +1.0 (an F stays 0)')]] })
    },
  },
  {
    id: 'cumulative-gpa', mode: 'grades', name: tx('Cumulative GPA'), about: tx('Your overall GPA once a new term\'s grades are in.'),
    covers: ['Cumulative GPA Calculator'],
    fields: [F.num('gpa', tx('GPA so far'), 3.2), F.num('credits', tx('Credits so far'), 45), F.num('term', tx('This term\'s GPA'), 3.8), F.num('termCredits', tx('This term\'s credits'), 15)],
    examples: ['cumulative gpa 3.2 over 45 credits plus 3.8 over 15'],
    read(line) { const m = /^cumulative gpa:? ([\d.]+) (?:over |for |with )?([\d.]+)(?: credits?)?,? (?:plus|and|then|\+) ([\d.]+) (?:over |for |with )?([\d.]+)(?: credits?)?$/i.exec(String(line).trim()); return m ? { gpa: m[1], credits: m[2], term: m[3], termCredits: m[4] } : null },
    solve(v, { locale: L }) {
      const g = N(v.gpa, tx('GPA so far'), { min: 0, max: 5 }), c = N(v.credits, tx('Credits so far'), { min: 0 }), t = N(v.term, tx('This term\'s GPA'), { min: 0, max: 5 }), tc = N(v.termCredits, tx('This term\'s credits'), { min: 0 })
      if (!(c + tc)) throw new Need(tx('Give the credits.'))
      const r = (g * c + t * tc) / (c + tc)
      return result({ answer: upTo(r, 2, L), value: roundTo(r, 2), line: `Cumulative GPA ${upTo(r, 2, L)} over ${shown(c + tc, L)} credits`, rows: [[tx('Credits in all'), shown(c + tc, L)]] })
    },
  },
  {
    id: 'cgpa', mode: 'grades', name: tx('SGPA to CGPA'), about: tx('Your CGPA from each semester\'s SGPA, weighted by credits when you give them.'),
    covers: ['SGPA to CGPA Calculator'],
    fields: [F.lines('terms', tx('Each semester: SGPA and credits'), '8.2 22\n8.6 24\n7.9 20', { placeholder: tx('One a line: 8.2 22 (credits optional)') })],
    examples: ['cgpa 8.2, 8.6, 7.9', 'sgpa to cgpa 8.2 22, 8.6 24'],
    read(line) { const m = /^(?:sgpa to cgpa|cgpa(?: from sgpa)?|sgpa):? (.+)$/i.exec(String(line).trim()); return m && !/%|percent/.test(line) ? { terms: m[1] } : null },
    solve(v, { locale: L }) {
      const rows = String(v.terms || '').split(/\n|,|;/).map((s) => s.trim()).filter(Boolean).map((s, i) => {
        const [g, c] = s.split(/\s+/).map(plainNumber)
        if (g == null || g > 10 || g < 0) throw new Need(tx('Semester {n}: an SGPA from 0 to 10.'), { n: i + 1 })
        return { g, c: c ?? 1 }
      })
      if (!rows.length) throw new Need(tx('Add each semester\'s SGPA.'))
      const c = rows.reduce((s, x) => s + x.c, 0)
      const r = rows.reduce((s, x) => s + x.g * x.c, 0) / c
      return result({ answer: upTo(r, 2, L), value: roundTo(r, 2), line: `CGPA ${upTo(r, 2, L)} over ${rows.length} semesters`, rows: [[tx('Semesters'), String(rows.length)], rows.some((x) => x.c !== 1) && [tx('Credits'), shown(c, L)], [tx('As a percentage (× 9.5)'), pct(r * 9.5, L)]] })
    },
  },
  {
    id: 'grade', mode: 'grades', name: tx('Weighted Grade'), about: tx('Your grade from each part\'s score and weight (homework 20%, exams 50%…).'),
    covers: ['Grade Calculator', 'Weighted Grade Calculator'],
    fields: [F.lines('parts', tx('Parts: score and weight'), 'Homework 90 20%\nExams 85 50%\nProject 92 30%', { placeholder: tx('One a line: Exams 85 50%') })],
    examples: ['grade homework 90 20%, exams 85 50%, project 92 30%'],
    read(line) { const m = /^(?:weighted )?grade:? (.+%.*)$/i.exec(String(line).trim()); return m ? { parts: m[1] } : null },
    solve(v, { locale: L }) {
      let sum = 0, w = 0
      for (const [i, s] of String(v.parts || '').split(/\n|,|;/).map((x) => x.trim()).filter(Boolean).entries()) {
        const m = /^(?:.*?\s)?([\d.]+)\s*%?\s+(?:weight\s*)?([\d.]+)\s*%$/i.exec(s) || /^(?:.*?\s)?([\d.]+)\s*\/\s*([\d.]+)\s+([\d.]+)\s*%$/i.exec(s)
        if (!m) throw new Need(tx('Part {n}: its score, then its weight as a percentage (85 50%).'), { n: i + 1 })
        const score = m[3] ? (Number(m[1]) / Number(m[2])) * 100 : Number(m[1]), weight = Number(m[3] || m[2])
        sum += score * weight; w += weight
      }
      if (!w) throw new Need(tx('Add the parts: a score and its weight.'))
      const g = sum / w
      const [, letter] = letterOf(g)
      return result({ answer: `${pct(g, L)} (${letter})`, value: roundTo(g, 2), line: `Weighted grade ${pct(g, L)}, ${letter}`, rows: [[tx('Weights add up to'), pct(w, L)], w !== 100 && [tx('Note'), tx('The weights don\'t add up to 100%: this is over what\'s given so far.')]] })
    },
  },
  {
    id: 'final-grade', mode: 'grades', name: tx('Final Exam Needed'), about: tx('What you need on the final for the grade you want.'),
    covers: ['Final Grade Calculator'],
    fields: [F.pct('now', tx('Grade now'), 85), F.pct('want', tx('Grade you want'), 90), F.pct('weight', tx('The final\'s weight'), 30)],
    examples: ['final grade now 85 want 90 final 30%'],
    read(line) {
      const s = norm(line)
      if (!/^final/.test(s)) return null
      const grab = (re) => (re.exec(s) || [])[1]
      const v = { now: grab(/(?:now|current|have)\s*([\d.]+)/), want: grab(/(?:want|need|target|goal)\s*([\d.]+)/), weight: grab(/(?:final|worth|weight)(?: is| exam)?\s*([\d.]+)\s*%/) || grab(/([\d.]+)\s*%/) }
      return v.now && v.want && v.weight ? v : null
    },
    solve(v, { locale: L }) {
      const now = N(v.now, tx('Grade now'), { min: 0 }), want = N(v.want, tx('Grade you want'), { min: 0 }), w = N(v.weight, tx('The final\'s weight'), { min: 0.01, max: 100 }) / 100
      const need = (want - now * (1 - w)) / w
      return result({ answer: pct(need, L), value: roundTo(need, 2), line: `For ${pct(want, L)}: ${pct(need, L)} on the final`, rows: [need > 100 && [tx('Note'), tx('Over 100%: out of reach unless there\'s extra credit.')], need <= 0 && [tx('Note'), tx('You have it already, whatever the final.')]] })
    },
  },
  {
    id: 'test-grade', mode: 'grades', name: tx('Test Grade'), about: tx('A test\'s percentage and letter from the questions right (or wrong) out of the total.'),
    covers: ['Test Grade Calculator'],
    fields: [F.num('right', tx('Correct answers'), 38), F.num('total', tx('Out of'), 45)],
    examples: ['test 38/45', 'test grade 7 wrong of 40'],
    read(line) {
      const s = norm(line)
      let m = /^(?:test|quiz|exam|score)(?: grade| score)?:? ([\d.]+) ?(?:\/|out of|of) ?([\d.]+)$/.exec(s)
      if (m) return { right: m[1], total: m[2] }
      m = /^(?:test|quiz|exam)(?: grade)?:? ([\d.]+) (?:wrong|missed|incorrect) (?:of|out of) ([\d.]+)$/.exec(s)
      if (m) return { right: Number(m[2]) - Number(m[1]), total: m[2] }
      return null
    },
    solve(v, { locale: L }) {
      const r = N(v.right, tx('Correct answers'), { min: 0 }), t = N(v.total, tx('Out of'), { min: 1 })
      if (r > t) throw new Need(tx('More right than there were questions.'))
      const p = (r / t) * 100
      const [, letter] = letterOf(p)
      return result({ answer: `${pct(p, L)} (${letter})`, value: roundTo(p, 2), line: `${shown(r, L)}/${shown(t, L)} = ${pct(p, L)}, ${letter}`, rows: [[tx('Wrong'), shown(t - r, L)], [tx('Each question'), pct(100 / t, L)]] })
    },
  },
  {
    id: 'cgpa-percent', mode: 'grades', name: tx('CGPA and Percentage'), about: tx('A 10-point CGPA as a percentage, or back (CBSE\'s × 9.5, or your university\'s own).'),
    covers: ['CGPA to Percentage', 'Percentage to CGPA'],
    fields: [F.num('x', tx('CGPA or percentage'), 8.4), F.choice('way', tx('Convert'), [['to-pct', tx('CGPA into a percentage')], ['to-cgpa', tx('A percentage into CGPA')]]), F.num('k', tx('Multiply by'), 9.5)],
    examples: ['cgpa 8.4 to percentage', '80% to cgpa'],
    read(line) {
      const s = norm(line)
      let m = /^(?:cgpa )?([\d.]+)(?: cgpa)? (?:to|in|as|into) (?:percentage|percent|%)$/.exec(s)
      if (m && /cgpa/.test(s)) return { x: m[1], way: 'to-pct', k: 9.5 }
      m = /^([\d.]+) ?(?:%|percent|percentage) (?:to|in|as|into) cgpa$/.exec(s)
      if (m) return { x: m[1], way: 'to-cgpa', k: 9.5 }
      return null
    },
    solve(v, { locale: L }) {
      const x = N(v.x, tx('CGPA or percentage'), { min: 0 }), k = N(v.k, tx('Multiply by'), { min: 0.01 })
      if (v.way === 'to-cgpa') { if (x > 100) throw new Need(tx('A percentage up to 100.')); const c = x / k; return result({ answer: upTo(Math.min(10, c), 2, L), value: roundTo(c, 2), line: `${pct(x, L)} = CGPA ${upTo(c, 2, L)}`, rows: [[tx('Taken as'), `${shown(k, L)} percentage points per CGPA point`]] }) }
      if (x > 10) throw new Need(tx('A CGPA up to 10.'))
      const p = x * k
      return result({ answer: pct(p, L), value: roundTo(p, 2), line: `CGPA ${shown(x, L)} = ${pct(p, L)}`, rows: [[tx('Taken as'), `CGPA × ${shown(k, L)} (CBSE's)`]], note: tx('Universities differ: some use (CGPA − 0.75) × 10. Your own rule wins.') })
    },
  },
  {
    id: 'gpa-percent', mode: 'grades', name: tx('GPA and Percentage'), about: tx('A percentage as a letter and GPA on the 4.0 scale, or a GPA as its percentage range.'),
    covers: ['Percentage to GPA', 'GPA to Percentage'],
    fields: [F.num('x', tx('Percentage or GPA'), 88), F.choice('way', tx('Convert'), [['to-gpa', tx('A percentage into GPA')], ['to-pct', tx('A GPA into a percentage')]])],
    examples: ['88% to gpa', 'gpa 3.3 to percentage'],
    read(line) {
      const s = norm(line)
      let m = /^([\d.]+) ?(?:%|percent|percentage) (?:to|in|as|into) gpa$/.exec(s)
      if (m) return { x: m[1], way: 'to-gpa' }
      m = /^(?:gpa )?([\d.]+)(?: gpa)? (?:to|in|as|into) (?:percentage|percent|%)$/.exec(s)
      if (m && /gpa/.test(s) && !/cgpa/.test(s)) return { x: m[1], way: 'to-pct' }
      return null
    },
    solve(v, { locale: L }) {
      const x = N(v.x, tx('Percentage or GPA'), { min: 0 })
      if (v.way === 'to-pct') {
        if (x > 4.3) throw new Need(tx('A GPA on the 4.0 scale.'))
        const i = BANDS.findIndex(([, , p]) => p <= x + 1e-9)
        const [lo, letter] = BANDS[i]
        const hi = i > 0 ? BANDS[i - 1][0] - 1 : 100
        return result({ answer: `${lo}–${hi}%`, value: lo, line: `GPA ${shown(x, L)} = ${letter} = ${lo}–${hi}%`, rows: [[tx('Letter grade'), letter]], note: tx('By the common US scale; your school\'s own wins.') })
      }
      if (x > 100) throw new Need(tx('A percentage up to 100.'))
      const [, letter, points] = letterOf(x)
      return result({ answer: `${shown(points, L)} (${letter})`, value: points, line: `${pct(x, L)} = ${letter} = ${shown(points, L)} GPA`, rows: [[tx('Letter grade'), letter]], note: tx('By the common US scale; your school\'s own wins.') })
    },
  },
]
