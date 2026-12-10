import assert from 'node:assert/strict'
import test from 'node:test'
import { Practice } from '../src/practice.ts'

test('shared lines survive forced replies and Black gets an automatic first move', () => {
  const p = Practice.start('Italian', 'black', [
    ['e4', 'e5', 'Nf3', 'Nc6'], ['e4', 'e5', 'Nf3', 'Nf6'], ['d4', 'd5']
  ], [0, 1])
  assert.equal(p.state.choices.length, 2)
  p.play('e5')
  assert.deepEqual(p.state.choices, [{line:0, ply:3}, {line:1, ply:3}])
  p.play('Nf6')
  assert.equal(p.state.done, true)
  assert.deepEqual(p.state.attempts.map(a => a.correct), [true, true])
})

test('first legal attempt and hints determine accuracy; review preserves the original score', () => {
  const p = Practice.start('Test', 'white', [['e4','e5','Nf3']], [0])
  const original = structuredClone(p.state)
  p.play({from:'e2',to:'e5'})
  assert.deepEqual(p.state, original)
  p.play('d4')
  assert.equal(p.state.fen, original.fen)
  p.play('e4')
  p.hint()
  const resumed = new Practice(JSON.parse(JSON.stringify(p.state)))
  resumed.play('Nf3')
  assert.deepEqual(resumed.state.attempts.map(a => a.correct), [false,false])
  resumed.review(1)
  assert.equal(resumed.state.fen, p.state.fen)
  resumed.play('Nf3')
  assert(resumed.state.done)
  assert.equal(resumed.state.attempts.length, 2)
})

test('saved moves from transpositions earn credit and offer follow or retry', () => {
  const lines = [
    ['Nf3','Nf6','g3','g6','Bg2'],
    ['g3','g6','Nf3','Nf6','d4','Bg7','Bg2']
  ]
  const p = Practice.start('Transposition', 'white', lines, [0])
  p.play('Nf3')
  p.play('g3')
  const before = p.state.fen
  p.play('d4')
  assert.equal(p.state.pending,'d4')
  assert.equal(p.state.fen,before)
  assert(p.state.attempts.every(a => a.correct))
  const retry = new Practice(structuredClone(p.state))
  retry.state.pending = ''
  retry.play('Bg2')
  assert(retry.state.done)
  assert.equal(retry.state.attempts.length,3)
  p.follow()
  assert.deepEqual(p.state.choices,[{line:1,ply:6}])
  p.play('Bg2')
  assert(p.state.done)
})
