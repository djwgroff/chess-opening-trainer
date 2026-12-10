import { Chess, type Square, type PieceSymbol } from 'chess.js'
import { Chessground } from '@lichess-org/chessground'
import type { Key } from '@lichess-org/chessground/types'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import './style.css'
import { addLine, newBook, exportPgn, importPgn, type Book, type Branch } from './book'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const click = (id: string, fn: () => void) => { el(id).onclick = fn }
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
const board = Chessground(el('board'), { coordinates: true, movable: { free: false, events: { after: played } } })
function played(from: Key, to: Key) {
  const moves = game.moves({ square: from as Square, verbose: true }).filter(m => m.to === to)
  if (moves.some(m => m.promotion)) {
    render()
    modal('Promote pawn', '<label>Piece<select id="piece"><option value="q">Queen</option><option value="r">Rook</option><option value="b">Bishop</option><option value="n">Knight</option></select></label>', 'Promote', () => commit(el<HTMLSelectElement>('piece').value as PieceSymbol))
  } else commit()
  function commit(promotion?: PieceSymbol) {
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
function render() {
  const book = active()
  game = new Chess()
  currentChildren = book?.children ?? []
  let last: [Key, Key] | undefined
  for (const san of path) {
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
  board.set({ fen: game.fen(), orientation: flipped ? 'black' : 'white', turnColor: color, lastMove: last, check: game.isCheck(), movable: { color: book ? color : undefined, dests: book ? dests : new Map() } })
  picker.replaceChildren(...books.map(b => new Option(b.name, b.id)))
  picker.value = selected
  picker.disabled = !book
  el<HTMLButtonElement>('prune').disabled = !path.length
  el('turn').textContent = color === 'white' ? '○ White to move' : '● Black to move'
  for (const id of ['start','back']) el<HTMLButtonElement>(id).disabled = !path.length
  for (const id of ['forward','end']) el<HTMLButtonElement>(id).disabled = !currentChildren.length
  for (const id of ['rename','delete','export']) el<HTMLButtonElement>(id).disabled = !book
  const moves = el('moves')
  moves.replaceChildren()
  let lines = 0
  function visit(children: Branch[], prefix: string[], indent: number) {
    children.forEach((node, index) => {
      const line = [...prefix, node.san]
      const button = document.createElement('button')
      const branch = indent + Number(index > 0)
      button.className = 'move' + (line.length === path.length && line.every((v,i) => v === path[i]) ? ' active' : '')
      button.style.paddingLeft = (12 + Math.min(branch, 7) * 14) + 'px'
      button.textContent = (index ? '↳ ' : '') + Math.ceil(line.length / 2) + (line.length % 2 ? '. ' : '… ') + node.san
      button.onclick = () => { path = line.slice(); render() }
      moves.append(button)
      if (!node.children.length) lines++
      visit(node.children, line, branch)
    })
  }
  visit(book?.children ?? [], [], 0)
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
