// Scores come from two searches rooted at the same FEN, so both use the
// player's perspective (including when the player is Black).
export const grading = { depth: 12, strongMaxCp: 35, playableMaxCp: 100, mistakeMaxCp: 250 }
export type Score = { kind: 'cp' | 'mate'; value: number }
export function assess(best: Score, played: Score) {
  if (played.kind === 'mate') {
    if (played.value > 0) return 'Strong alternative'
    if (best.kind !== 'mate' || best.value >= 0) return 'Blunder'
    return played.value <= best.value ? 'Strong alternative' : 'Playable deviation'
  }
  if (best.kind === 'mate') return best.value > 0 ? 'Mistake' : 'Strong alternative'
  const loss = best.value - played.value
  if (loss <= grading.strongMaxCp) return 'Strong alternative'
  if (loss <= grading.playableMaxCp) return 'Playable deviation'
  if (loss <= grading.mistakeMaxCp) return 'Mistake'
  return 'Blunder'
}

interface Search { move: string; score: Score; pv: string[] }
export async function analyze(fen: string, candidate: string | undefined, signal: AbortSignal) {
  signal.throwIfAborted()
  const worker = new Worker(import.meta.env.BASE_URL + 'stockfish/stockfish-nnue-16-single.js')
  function request<T>(commands: string[], parse: (line: string) => T | undefined): Promise<T> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted()
      const abort = () => finish(() => reject(signal.reason))
      const timer = setTimeout(() => finish(() => reject(Error('Stockfish timed out.'))), 45000)
      function finish(fn: () => void) {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        worker.onmessage = worker.onerror = null
        fn()
      }
      signal.addEventListener('abort', abort, { once: true })
      worker.onerror = () => finish(() => reject(Error('Stockfish could not run.')))
      worker.onmessage = event => {
        try {
          const result = parse(String(event.data).trim())
          if (result !== undefined) finish(() => resolve(result))
        } catch (error) { finish(() => reject(error)) }
      }
      for (const command of commands) worker.postMessage(command)
    })
  }
  async function search(move?: string) {
    let evaluation: Omit<Search, 'move'> | undefined
    return request<Search>(['position fen ' + fen, 'go depth ' + grading.depth + (move ? ' searchmoves ' + move : '')], line => {
      const score = line.match(/\bscore (cp|mate) (-?\d+)\b/)
      const pv = line.match(/\bpv (.+)$/)
      if (score && pv && !/upperbound|lowerbound/.test(line) && line.includes('depth ' + grading.depth + ' ')) {
        evaluation = { score: { kind: score[1] as Score['kind'], value: Number(score[2]) }, pv: pv[1].split(/\s+/) }
      }
      if (line.startsWith('bestmove ')) {
        if (!evaluation) throw Error('Stockfish returned no evaluation.')
        const chosen = line.split(' ')[1]
        if (evaluation.pv[0] !== chosen || (move && chosen !== move)) throw Error('Unexpected engine line.')
        return { ...evaluation, move: chosen }
      }
    })
  }
  try {
    await request(['uci'], line => line === 'uciok' || undefined)
    await request(['setoption name Use NNUE value false','isready'], line => line === 'readyok' || undefined)
    const best = await search()
    const played = candidate && candidate !== best.move ? await search(candidate) : best
    return { best, played }
  } finally { worker.terminate() }
}
