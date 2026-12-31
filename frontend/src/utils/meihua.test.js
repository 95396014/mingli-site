import assert from 'node:assert/strict'
import test from 'node:test'
import { HEXAGRAMS, meihuaByNumber } from './meihua.js'

test('第 1–64 卦应从静态《周易》字典读取真实卦辞、彖曰、大象与六爻爻辞', () => {
  for (let no = 1; no <= 64; no++) {
    const hex = HEXAGRAMS.find(h => h.no === no)
    assert.ok(hex, `缺少第 ${no} 卦`)
    assert.ok(hex.judgment && !hex.judgment.includes('详见《周易》原文'), `第 ${no} 卦卦辞仍为占位模板`)
    assert.ok(hex.tuan && !hex.tuan.includes('刚柔相摩，八卦相荡'), `第 ${no} 卦彖传仍为占位模板`)
    assert.ok(hex.xiang && (no === 42 || !hex.xiang.includes('君子以见善则迁，有过则改')), `第 ${no} 卦大象仍为占位模板`)
    assert.equal(hex.lines.length, 6, `第 ${no} 卦应有 6 爻`)
    hex.lines.forEach((line, idx) => {
      assert.equal(line.n, idx + 1)
      assert.ok(line.text && !line.text.includes('详见《周易》原文'), `第 ${no} 卦第 ${idx + 1} 爻仍为占位模板`)
      assert.ok(line.xiang && !/^象曰：爻\d+$/.test(line.xiang), `第 ${no} 卦第 ${idx + 1} 爻小象仍为占位模板`)
    })
  }
})

test('乾卦、屯卦、泰卦原文与动爻 lineText 准确匹配', () => {
  const qian = HEXAGRAMS.find(h => h.no === 1)
  assert.equal(qian.judgment, '元，亨，利，贞。')
  assert.match(qian.tuan, /大哉乾元/)
  assert.match(qian.xiang, /天行健/)

  const tun = HEXAGRAMS.find(h => h.no === 3)
  assert.match(tun.judgment, /元，亨，利，贞，勿用，有攸往，利建侯/)
  assert.match(tun.xiang, /云雷，屯/)

  // 上卦 8(坤) 下卦 1(乾) -> 第 11 卦 地天泰，动爻 2
  const res = meihuaByNumber(8, 1, 2)
  assert.equal(res.ben.no, 11)
  assert.equal(res.ben.name, '地天泰')
  assert.match(res.ben.judgment, /小往大来，吉亨/)
  assert.match(res.lineText.text, /包荒，用冯河/)
})
