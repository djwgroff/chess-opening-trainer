import { Chess, type Square, type PieceSymbol } from 'chess.js'
import { Chessground } from '@lichess-org/chessground'
import type { Key } from '@lichess-org/chessground/types'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import './style.css'
import { addLine, newBook, exportPgn, importPgn, type Book, type Branch } from './book'
import { Practice, variations } from './practice'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const click = (id: string, fn: () => void) => { el(id).onclick = fn }
const root = document.documentElement
function updateThemeLabel() {
  const label = root.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme'
  el('theme-label').textContent = label
  el('theme').setAttribute('aria-label', 'Switch to ' + label.toLowerCase())
}
updateThemeLabel()
click('theme', () => {
  const theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  root.dataset.theme = theme
  updateThemeLabel()
  try {
    localStorage.setItem('chess-opening-trainer.theme', theme)
  } catch {
    el('message').textContent = 'Theme changed for this visit. The preference could not be saved.'
  }
})
const key = 'opening-atlas.library.v1'
const sample = newBook('Italian Game')
addLine(sample.children, ['e4','e5','Nf3','Nc6','Bc4','Bc5'])
addLine(sample.children, ['e4','e5','Nf3','Nc6','Bc4','Nf6'])
let books: Book[] = [sample]
let selected = sample.id
let path: string[] = []
let flipped = false
let writable = true
try {
  const saved = localStorage.getItem(key)
  if (saved) {
    const data = JSON.parse(saved)
    if (!Array.isArray(data.books) || !data.books.every((b: Book) => b && typeof b.name === 'string' && Array.isArray(b.children))) throw Error()
    books = data.books
    selected = books.find(b => b.id === data.selected)?.id ?? books[0]?.id ?? ''
  }
} catch {
  writable = false
  el('message').textContent = 'Local storage could not be read. Changes will last for this visit only.'
}
const active = () => books.find(b => b.id === selected)
function save() {
  if (!writable) return
  try {
    localStorage.setItem(key, JSON.stringify({ books, selected }))
    el('status').textContent = 'Saved locally'
  } catch { el('status').textContent = 'Save failed'; el('message').textContent = 'Local save failed. Export your repertoire to keep a copy.' }
}
let game = new Chess()
const progressKey = 'chess-opening-trainer.practice.v1'
let drill: Practice | undefined
let practicing = false
let job: AbortController | undefined
let engineMessage = ''
let engineFailed = false
let continuation: { moves: string[]; positions: string[]; step: number } | undefined
function resetEngine() {
  job?.abort()
  job = undefined
  engineMessage = ''
  engineFailed = false
  continuation = undefined
}

async function runEngine(owner: Practice) {
  const s = owner.state
  const { fen, candidate } = s
  const task = new AbortController()
  job = task
  try {
    const { analyze, assess } = await import('./engine')
    const { best, played } = await analyze(fen, candidate, task.signal)
    if (task.signal.aborted || drill !== owner || !practicing || s.fen !== fen) return
    if (!candidate) {
      owner.engineReply(best.move)
      resetEngine()
      savePractice()
      return
    }
    const game = new Chess(fen)
    const moves: string[] = []
    const positions = [fen]
    for (const uci of played.pv) {
      moves.push(game.move(uci).san)
      positions.push(game.fen())
    }
    const mateInOne = moves[1]?.endsWith('#')
    const bestSan = new Chess(fen).move(best.move).san
    engineMessage = 'Stockfish: ' + assess(best.score, played.score) + '. Best move: ' + bestSan + '.'
    if (mateInOne) engineMessage += ' ' + moves[0] + ' allows mate in one.'
    continuation = { moves, positions, step: 0 }
  } catch {
    if (task.signal.aborted) return
    engineFailed = true
    engineMessage = 'Stockfish analysis is unavailable.'
  }
  if (!task.signal.aborted) { job = undefined; render() }
}
try {
  const raw = localStorage.getItem(progressKey)
  if (raw) {
    const saved = JSON.parse(raw)
    const restored = new Practice(saved.state)
    new Chess(restored.state.fen)
    drill = restored
    practicing = saved.open === true
  }
} catch { el('message').textContent = 'Practice progress could not be restored.' }
function savePractice() {
  try { localStorage.setItem(progressKey, JSON.stringify({ open: practicing, state: drill?.state })) }
  catch { el('drill-error').textContent = 'Practice progress could not be saved on this device.' }
  render()
}
const board = Chessground(el('board'), { coordinates: true, movable: { free: false, events: { after: played } } })
function played(from: Key, to: Key) {
  const moves = game.moves({ square: from as Square, verbose: true }).filter(m => m.to === to)
  if (moves.some(m => m.promotion)) {
    render()
    modal('Promote pawn', '<label>Piece<select id="piece"><option value="q">Queen</option><option value="r">Rook</option><option value="b">Bishop</option><option value="n">Knight</option></select></label>', 'Promote', () => commit(el<HTMLSelectElement>('piece').value as PieceSymbol))
  } else commit()
  function commit(promotion?: PieceSymbol) {
    if (practicing && drill) {
      resetEngine()
      drill.play({ from, to, promotion })
      savePractice()
      return
    }
    const book = active()
    if (!book) return
    const move = game.move({ from, to, promotion })
    path.push(move.san)
    addLine(book.children, path)
    save()
    render()
  }
}

const picker = el<HTMLSelectElement>('library')
let currentChildren: Branch[] = []
let arrowNavigating = false
let arrowDelay: number | undefined
let arrowRepeat: number | undefined
function navigateArrow(key: 'ArrowLeft' | 'ArrowRight') {
  if (practicing || el<HTMLDialogElement>('dialog').open) return false
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused.closest('input, select, textarea, [contenteditable="true"]')) return false
  let next = path
  if (key === 'ArrowLeft') next = path.slice(0, -1)
  else {
    let children = active()?.children ?? []
    for (const san of path) children = children.find(node => node.san === san)?.children ?? []
    if (!children.length) return false
    next = [...path, children[0].san]
  }
  if (next.length === path.length && next.every((move, i) => move === path[i])) return false
  arrowNavigating = true
  path = next
  render()
  requestAnimationFrame(() => { arrowNavigating = false })
  return true
}
document.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  if (!navigateArrow(event.key)) return
  if (!event.repeat) {
    window.clearTimeout(arrowDelay)
    window.clearInterval(arrowRepeat)
    arrowDelay = window.setTimeout(() => {
      arrowRepeat = window.setInterval(() => navigateArrow(event.key as 'ArrowLeft' | 'ArrowRight'), 55)
    }, 350)
  }
})
document.addEventListener('keyup', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  window.clearTimeout(arrowDelay)
  window.clearInterval(arrowRepeat)
})
window.addEventListener('blur', () => {
  window.clearTimeout(arrowDelay)
  window.clearInterval(arrowRepeat)
})
function render() {
  const book = active()
  const session = practicing ? drill?.state : undefined
  game = session ? new Chess(continuation?.positions[continuation.step] ?? session.fen) : new Chess()
  currentChildren = book?.children ?? []
  let last: [Key, Key] | undefined
  for (const san of session ? [] : path) {
    const move = game.move(san)
    last = [move.from, move.to]
    currentChildren = currentChildren.find(n => n.san === san)!.children
  }
  const color = game.turn() === 'w' ? 'white' : 'black'
  const dests = new Map<Key, Key[]>()
  for (const move of game.moves({ verbose: true })) {
    const squares = dests.get(move.from) ?? []
    squares.push(move.to)
    dests.set(move.from, squares)
  }
  const canPlay = session ? !session.done && !session.pending && !drill!.engineTurn && !drill!.needsResponse && !continuation?.step : !!book
  board.set({ fen: game.fen(), orientation: session?.color ?? (flipped ? 'black' : 'white'), turnColor: color, lastMove: last, check: game.isCheck(), movable: { color: canPlay ? color : undefined, dests: canPlay ? dests : new Map() } })
  el('editor').hidden = !!session
  el('drill').hidden = !session
  el('flip').hidden = !!session
  document.querySelector<HTMLElement>('.navigation')!.hidden = !!session
  el('turn').textContent = color === 'white' ? 'White to move' : 'Black to move'
  el('turn').dataset.color = color
  if (session) {
    renderPractice()
    return
  }
  el('resume').hidden = !drill
  el<HTMLButtonElement>('practice').disabled = !book?.children.length
  picker.replaceChildren(...books.map(b => new Option(b.name, b.id)))
  picker.value = selected
  picker.disabled = !book
  el<HTMLButtonElement>('prune').disabled = !path.length
  for (const id of ['start','back']) el<HTMLButtonElement>(id).disabled = !path.length
  for (const id of ['forward','end']) el<HTMLButtonElement>(id).disabled = !currentChildren.length
  for (const id of ['rename','delete','export']) el<HTMLButtonElement>(id).disabled = !book
  const moves = el('moves')
  moves.replaceChildren()
  let lines = 0
  const part = (tag: string, className: string, text = '') => {
    const element = document.createElement(tag)
    element.className = className
    element.textContent = text
    return element
  }
  function moveButton(node: Branch, line: string[], numbered: boolean) {
    const button = document.createElement('button')
    button.className = 'move'
    button.tabIndex = 0
    if (line.length === path.length && line.every((v,i) => v === path[i])) button.setAttribute('aria-current', 'step')
    const number = Math.ceil(line.length / 2) + (line.length % 2 ? '.' : '…')
    button.setAttribute('aria-label', number + ' ' + node.san)
    if (numbered) button.append(part('span', 'move-number', number))
    button.append(node.san)
    button.onclick = () => {
      path = line.slice()
      render()
      moves.querySelector<HTMLButtonElement>('[aria-current]')?.focus({ preventScroll: true })
    }
    button.dataset.path = JSON.stringify(line)
    if (!node.children.length) lines++
    return button
  }
  // A side line, written inline. Its own alternatives follow in brackets.
  function writeVariation(box: HTMLElement, start: Branch, prefix: string[]) {
    let node: Branch | undefined = start
    let others: Branch[] = []
    let line = prefix
    let interrupted = true
    while (node) {
      line = [...line, node.san]
      box.append(moveButton(node, line, interrupted || line.length % 2 === 1))
      for (const other of others) {
        const nested = part('span', 'sub-variation')
        writeVariation(nested, other, line.slice(0, -1))
        box.append(nested)
      }
      interrupted = others.length > 0
      others = node.children.slice(1)
      node = node.children[0]
    }
  }
  // Main line: number, White, Black. Side lines sit below the move they replace.
  let children = book?.children ?? []
  let prefix: string[] = []
  let row: HTMLElement | undefined
  while (children.length) {
    const [main, ...others] = children
    const line = [...prefix, main.san]
    const white = line.length % 2 === 1
    if (white || !row) {
      row = part('div', 'move-row')
      row.append(part('span', 'move-index', String(Math.ceil(line.length / 2))))
      if (!white) row.append(part('span', 'move-gap', '…'))
      moves.append(row)
    }
    row.append(moveButton(main, line, false))
    if (others.length) {
      if (white && main.children.length) row.append(part('span', 'move-gap', '…'))
      const block = part('div', 'variation-block')
      for (const other of others) {
        const variation = part('div', 'variation-line')
        writeVariation(variation, other, prefix)
        block.append(variation)
      }
      moves.append(block)
      row = undefined
    }
    prefix = line
    children = main.children
  }
  const current = arrowNavigating ? null : moves.querySelector<HTMLElement>('[aria-current]')
  if (current) {
    const item = current.getBoundingClientRect()
    const list = moves.getBoundingClientRect()
    if (item.top < list.top) moves.scrollTop += item.top - list.top
    if (item.bottom > list.bottom) moves.scrollTop += item.bottom - list.bottom
  }
  if (!lines) moves.textContent = book ? 'Your first move starts a line.' : 'Create or import a repertoire to begin.'
  el('count').textContent = lines + (lines === 1 ? ' line' : ' lines')
}
function modal(title: string, fields: string, action: string, submit: () => void) {
  const dialog = el<HTMLDialogElement>('dialog')
  el('dialogTitle').textContent = title
  el('fields').innerHTML = fields
  el('confirm').textContent = action
  el('error').textContent = ''
  dialog.querySelector('form')!.onsubmit = event => {
    if (event.submitter !== el('confirm')) return
    event.preventDefault()
    try { submit(); dialog.close() } catch (e) { el('error').textContent = e instanceof Error ? e.message : 'Unable to complete this action.' }
  }
  dialog.showModal()
}
const nameField = '<label>Repertoire name<input id="name" required maxlength="100" autocomplete="off"></label>'
function name() {
  const value = el<HTMLInputElement>('name').value.trim()
  if (!value) throw Error('Enter a repertoire name.')
  return value
}
function activate(id: string) { selected = id; path = []; save(); render() }
picker.onchange = () => activate(picker.value)
click('new', () => modal('New repertoire', nameField, 'Create', () => { const b = newBook(name()); books.push(b); activate(b.id) }))
click('rename', () => {
  modal('Rename repertoire', nameField, 'Save', () => { active()!.name = name(); save(); render() })
  el<HTMLInputElement>('name').value = active()!.name
})
click('delete', () => modal('Delete repertoire?', '<p>All saved lines in this repertoire will be removed.</p>', 'Delete', () => { books = books.filter(b => b.id !== selected); activate(books[0]?.id ?? '') }))
click('import', () => modal('Import repertoire', nameField + '<label>PGN<textarea id="pgn" required placeholder="1. e4 e5 2. Nf3"></textarea></label>', 'Import', () => {
  const b = importPgn(el<HTMLTextAreaElement>('pgn').value, name())
  books.push(b); activate(b.id)
}))
click('export', () => {
  const book = active()!
  const url = URL.createObjectURL(new Blob([exportPgn(book)], { type: 'application/x-chess-pgn' }))
  const link = document.createElement('a')
  link.href = url; link.download = book.name + '.pgn'; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})
click('flip', () => { flipped = !flipped; render() })
click('start', () => { path = []; render() })
click('back', () => { path.pop(); render() })
click('forward', () => { path.push(currentChildren[0].san); render() })
click('end', () => {
  let next = currentChildren
  while (next.length) { path.push(next[0].san); next = next[0].children }
  render()
})
render()

click('prune', () => modal('Remove ' + path.at(-1) + '?', '<p>This removes the selected move and all continuations from it.</p>', 'Remove', () => {
  const san = path.pop()!
  let siblings = active()!.children
  for (const prior of path) siblings = siblings.find(n => n.san === prior)!.children
  siblings.splice(siblings.findIndex(n => n.san === san), 1)
  save()
  render()
}))
function renderPractice() {
  const s = drill!.state
  const gap = drill!.needsResponse
  const thinking = drill!.engineTurn
  const needsEngine = !s.done && (!!s.candidate || thinking)
  if (needsEngine && !job && !engineMessage) void runEngine(drill!)
  el('assessment').textContent = engineMessage || (job ? 'Stockfish is thinking…' : '')
  el('engine-retry').hidden = !engineFailed
  el('inspect-line').hidden = !continuation
  if (continuation) {
    const { moves, step } = continuation
    el('continuation').textContent = 'Line: ' + moves.join(' ') + (step ? ' · Viewing ' + moves[step - 1] : '')
    el<HTMLButtonElement>('line-back').disabled = !step
    el<HTMLButtonElement>('line-next').disabled = step >= moves.length
  }
  el('add-response').hidden = !gap || !books.some(b => b.id === s.engine?.bookId)
  el('drill-title').textContent = s.done ? 'Drill complete' : s.reviewing ? 'Position review' : 'Practice'
  el('drill-book').textContent = s.name + ' · Playing ' + s.color + (s.engine ? ' against Stockfish' : '')
  el('feedback').textContent = gap ? 'No response saved here. This position is unscored.' : s.feedback || (s.done || thinking ? '' : 'Play your move.')
  el('hint').hidden = s.done || !!s.pending || thinking || gap || !!continuation?.step
  el('finish').textContent = gap ? 'End drill' : 'Finish drill'
  el('finish').hidden = s.done
  el('follow').hidden = el('retry').hidden = !s.pending
  const review = el('review')
  review.replaceChildren()
  const total = s.attempts.length
  const correct = s.attempts.filter(a => a.correct).length
  el('accuracy').textContent = ''
  if (!s.done) return
  el('accuracy').textContent = total
    ? 'First-try, unaided recall: ' + correct + '/' + total + ' (' + Math.round(100 * correct / total) + '%)'
    : 'No positions attempted.'
  s.attempts.forEach((attempt, i) => {
    if (attempt.correct) return
    const button = document.createElement('button')
    button.textContent = 'Retry position ' + (i + 1)
    button.onclick = () => { drill!.review(i); savePractice() }
    review.append(button)
  })
}

click('practice', () => {
  const book = active()!
  const lines = variations(book.children)
  modal('Practice ' + book.name,
    '<label>Your color<select id="practice-color"><option value="white">White</option><option value="black">Black</option></select></label><label>Opponent<select id="opponent"><option value="lines">Selected variations</option><option value="engine">Stockfish</option></select></label><fieldset id="variations"><legend>Variations to drill</legend></fieldset>',
    'Start drill', () => {
      const selected = [...el('variations').querySelectorAll<HTMLInputElement>('input:checked')].map(box => Number(box.value))
      const engine = el<HTMLSelectElement>('opponent').value === 'engine'
      drill = Practice.start(book.name, el<HTMLSelectElement>('practice-color').value as 'white' | 'black', lines,
        engine ? lines.map((_, i) => i) : selected, engine ? book.id : undefined)
      resetEngine()
      if (engine) save()
      practicing = true
      savePractice()
    })
  el<HTMLSelectElement>('opponent').onchange = event => {
    el('variations').hidden = (event.target as HTMLSelectElement).value === 'engine'
  }
  lines.forEach((line, i) => {
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.value = String(i)
    box.checked = true
    const notation = line.map((san, ply) => ply % 2 ? san : (1 + ply / 2) + '. ' + san).join(' ')
    label.append(box, notation)
    el('variations').append(label)
  })
})
click('hint', () => { drill!.hint(); savePractice() })
click('follow', () => { drill!.follow(); savePractice() })
click('retry', () => {
  drill!.state.pending = ''
  drill!.state.feedback = 'Retry your selected line.'
  savePractice()
})
click('finish', () => {
  resetEngine()
  Object.assign(drill!.state, { done: true, pending: '', candidate: undefined, feedback: '' })
  savePractice()
})
click('leave', () => { resetEngine(); practicing = false; savePractice() })
click('resume', () => { practicing = true; savePractice() })
click('engine-retry', () => { resetEngine(); render() })
click('line-back', () => { continuation!.step--; render() })
click('line-next', () => { continuation!.step++; render() })
click('line-return', () => {
  resetEngine()
  delete drill!.state.candidate
  savePractice()
})
click('add-response', () => {
  const engine = drill!.state.engine!
  const book = books.find(b => b.id === engine.bookId)
  if (!book || !drill!.needsResponse) return
  selected = book.id
  path = [...engine.history]
  flipped = drill!.state.color === 'black'
  addLine(book.children, path)
  drill!.state.done = true
  practicing = false
  resetEngine()
  save()
  savePractice()
})
