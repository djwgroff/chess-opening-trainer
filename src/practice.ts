import { Chess } from 'chess.js'
import type { Branch } from './book'

export function variations(nodes: Branch[], prefix: string[] = []): string[][] {
  return nodes.flatMap(node => {
    const line = [...prefix, node.san]
    return node.children.length ? variations(node.children, line) : [line]
  })
}

type Cursor = { line: number; ply: number }
type Position = { fen: string; choices: Cursor[] }
type Attempt = Position & { correct: boolean }
export interface Drill extends Position {
  name: string
  color: 'white' | 'black'
  lines: string[][]
  attempts: Attempt[]
  counted: boolean
  pending: string
  feedback: string
  done: boolean
  reviewing: boolean
}

function key(fen: string) { return fen.split(' ').slice(0, 4).join(' ') }

export class Practice {
  readonly state: Drill
  private index = new Map<string, Cursor[]>()
  constructor(state: Drill) {
    this.state = state
    state.lines.forEach((line, i) => {
      const game = new Chess()
      line.forEach((move, ply) => {
        const position = key(game.fen())
        const options = this.index.get(position) ?? []
        options.push({ line: i, ply })
        this.index.set(position, options)
        game.move(move)
      })
    })
  }

  static start(name: string, color: Drill['color'], lines: string[][], selected: number[]) {
    const choices = selected.map(line => ({ line, ply: 0 }))
    if (!choices.length) throw Error('Select at least one variation.')
    const drill = new Practice({ name, color, lines, choices, fen: new Chess().fen(), attempts: [],
      counted: false, done: false, reviewing: false, pending: '', feedback: '' })
    drill.opponent()
    return drill
  }

  private moveAt(c: Cursor) { return this.state.lines[c.line][c.ply] }

  private advance(move: string, options: Cursor[]) {
    const s = this.state
    const game = new Chess(s.fen)
    game.move(move)
    s.fen = game.fen()
    s.choices = options.filter(c => this.moveAt(c) === move)
      .map(c => ({ ...c, ply: c.ply + 1 })).filter(c => this.moveAt(c))
    s.done = s.reviewing || !s.choices.length
    s.counted = false
    s.pending = ''
    s.feedback = ''
  }

  private opponent() {
    const s = this.state
    if (s.done || new Chess(s.fen).turn() === s.color[0]) return
    const moves = [...new Set(s.choices.map(c => this.moveAt(c)))]
    this.advance(moves[Math.floor(Math.random() * moves.length)], s.choices)
  }

  private record(correct: boolean) {
    const s = this.state
    if (!s.counted && !s.reviewing) s.attempts.push({ fen: s.fen, choices: s.choices, correct })
    s.counted = true
  }

  play(input: { from: string; to: string; promotion?: string } | string) {
    const s = this.state
    if (s.done || s.pending) return
    let move: string
    try { move = new Chess(s.fen).move(input).san } catch { return }
    const saved = this.index.get(key(s.fen)) ?? []
    this.record(saved.some(c => this.moveAt(c) === move))
    if (s.choices.some(c => this.moveAt(c) === move)) {
      this.advance(move, s.choices)
      this.opponent()
    } else if (saved.some(c => this.moveAt(c) === move)) {
      s.pending = move
      s.feedback = move + ' is saved in this repertoire. Follow it or retry your selected line.'
    } else s.feedback = move + ' is outside your repertoire. Try again.'
  }

  follow() {
    const s = this.state
    if (!s.pending) return
    this.advance(s.pending, this.index.get(key(s.fen))!)
    this.opponent()
  }

  hint() {
    if (this.state.done || this.state.pending) return
    this.record(false)
    this.state.feedback = 'Try ' + this.moveAt(this.state.choices[0]) + '.'
  }

  review(index: number) {
    const s = this.state
    const attempt = s.attempts[index]
    Object.assign(s, { fen: attempt.fen, choices: attempt.choices, reviewing: true, done: false,
      counted: false, pending: '', feedback: 'Retry this position.' })
  }
}
