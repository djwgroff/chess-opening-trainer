import { Chess } from 'chess.js'

export interface Branch { san: string; children: Branch[] }
export interface Book { id: string; name: string; children: Branch[] }

export function addLine(root: Branch[], moves: string[]) {
  let siblings = root
  for (const san of moves) {
    let node = siblings.find(move => move.san === san)
    if (!node) {
      node = { san, children: [] }
      siblings.push(node)
    }
    siblings = node.children
  }
}

export function newBook(name: string): Book {
  return { id: crypto.randomUUID(), name, children: [] }
}

export function importPgn(source: string, name: string) {
  const book = newBook(name)
  if (/^\s*\[FEN\s/im.test(source)) throw Error('Choose a PGN starting from the standard opening position.')
  const body = source.replace(/\{[^}]*\}|;[^\r\n]*|^\s*%[^\r\n]*/gm, ' ')
    .replace(/^\s*\[[^\r\n]*\]\s*$/gm, ' ')
    .replace(/\$\d+|\d+\.(?:\.\.)?/g, ' ')
  const stack: string[][] = []
  let path: string[] = []
  let game = new Chess()
  const restore = (line: string[]) => {
    path = line
    game = new Chess()
    for (const san of path) game.move(san)
  }
  for (const token of body.match(/\(|\)|[^\s()]+/g) ?? []) {
    if (token === '(') {
      if (!path.length) throw Error('A variation must follow a move.')
      stack.push(path)
      restore(path.slice(0, -1))
    } else if (token === ')') {
      const prior = stack.pop()
      if (!prior) throw Error('Unexpected closing parenthesis.')
      restore(prior)
    } else if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(token)) {
      if (!stack.length) restore([])
    } else {
      const move = game.move(token)
      path.push(move.san)
      addLine(book.children, path)
    }
  }
  if (stack.length) throw Error('A variation is missing its closing parenthesis.')
  if (!book.children.length) throw Error('Paste a PGN containing at least one move.')
  return book
}

// A game per terminal line keeps exports readable by single-line PGN readers.
export function exportPgn(book: Book) {
  const game = new Chess()
  game.setHeader('Event', book.name.replace(/["\\\r\n]/g, ' '))
  const games: string[] = []
  function visit(children: Branch[]) {
    if (!children.length) games.push(game.pgn())
    for (const child of children) {
      game.move(child.san)
      visit(child.children)
      game.undo()
    }
  }
  visit(book.children)
  return games.join('\n\n')
}
