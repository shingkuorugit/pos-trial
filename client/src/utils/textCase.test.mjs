import test from 'node:test'
import assert from 'node:assert/strict'
import { nameCase, emailCase } from './textCase.mjs'

test('names: first letter capital, the rest small, per word', () => {
  assert.equal(nameCase('mary ann'), 'Mary Ann')
  assert.equal(nameCase('JOHN SMITH'), 'John Smith')
  assert.equal(nameCase("o'BRIEN"), "O'Brien")
  assert.equal(nameCase('anne-marie'), 'Anne-Marie')
  assert.equal(nameCase('nguyễn văn an'), 'Nguyễn Văn An')
})
test('names keep spaces while typing and cope with empty input', () => {
  assert.equal(nameCase('mary '), 'Mary ')
  assert.equal(nameCase(''), '')
  assert.equal(nameCase(null), '')
})
test('emails are all small', () => {
  assert.equal(emailCase('Allan.NG@Gmail.com'), 'allan.ng@gmail.com')
  assert.equal(emailCase(undefined), '')
})
