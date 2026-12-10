import assert from 'node:assert/strict'
import test from 'node:test'
import { assess } from '../src/engine.ts'
import { Practice } from '../src/practice.ts'

const cp = value => ({ kind: 'cp', value })
const mate = value => ({ kind: 'mate', value })

test('engine quality is separate from repertoire recall', () => {
  const drill = Practice.start('Italian', 'white', [['e4','e5']], [0])
  drill.play('d4')
  assert.equal(drill.state.candidate, 'd2d4')
  assert.equal(assess(cp(24), cp(18)), 'Strong alternative')
  assert.deepEqual(drill.state.attempts.map(a => a.correct), [false])
  drill.play('e4')
  assert.equal(drill.state.candidate, undefined)
  assert.deepEqual(drill.state.attempts.map(a => a.correct), [false])
})

test('grades lost centipawns and forced mates separately', () => {
  assert.equal(assess(cp(-20), cp(-80)), 'Playable deviation')
  assert.equal(assess(cp(10), cp(-140)), 'Mistake')
  assert.equal(assess(cp(10), cp(-300)), 'Blunder')
  assert.equal(assess(cp(0), mate(-1)), 'Blunder')
  assert.equal(assess(mate(2), cp(230)), 'Mistake')
  assert.equal(assess(mate(2), mate(5)), 'Strong alternative')
  assert.equal(assess(mate(-4), mate(-4)), 'Strong alternative')
})

test('engine opening as White hands off the exact unscored gap', () => {
  const drill = Practice.start('Italian', 'black', [['e4','e5']], [0], 'book')
  assert(drill.engineTurn)
  drill.engineReply('d2d4')
  assert(drill.needsResponse)
  drill.hint()
  drill.play('d5')
  assert.equal(drill.state.attempts.length, 0)
  assert.deepEqual(drill.state.engine.history, ['d4'])
})
