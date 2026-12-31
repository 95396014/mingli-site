import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateBazi, yongShenOf } from './bazi.js'

const beijing = { year: 2000, month: 1, day: 1, hour: 12, lng: 116.4074, place: '北京' }

test('阴年男命逆数到大雪，2008 年交乙亥运，忽略冬至', () => {
  const chart = calculateBazi({ ...beijing, gender: 0 })
  assert.deepEqual(chart.pillars.map(p => p.ganzhi), ['己卯', '丙子', '戊午', '戊午'])
  assert.equal(chart.qiYunAgeText, '8岁2个月')
  assert.equal(chart.qiYunDate, '2008 年起运')
  assert.equal(chart.daYunList[0].startYear, 2008)
  assert.equal(chart.daYunList[0].ganzhi, '乙亥')
})

test('阴年女命顺数到小寒', () => {
  const chart = calculateBazi({ ...beijing, gender: 1 })
  assert.equal(chart.qiYunAgeText, '1岁7个月')
  assert.equal(chart.daYunList[0].startYear, 2001)
  assert.equal(chart.daYunList[0].ganzhi, '丁丑')
})

test('流年干支按公历年份取值，不从大运干支顺推', () => {
  const chart = calculateBazi({ ...beijing, gender: 0 })
  const flow = chart.daYunList.flatMap(dy => dy.liuNian)
  assert.equal(flow.find(row => row.year === 2024).ganzhi, '甲辰')
  assert.equal(flow.find(row => row.year === 2025).ganzhi, '乙巳')
})

test('早晚子时 OFF：23 点后按次日算日柱，并按次日日干起子时', () => {
  const chart = calculateBazi({ year: 2000, month: 1, day: 1, hour: 23, minute: 30, lng: 120, gender: 0, zaoWanZi: false })
  assert.deepEqual(chart.pillars.map(p => p.ganzhi), ['己卯', '丙子', '己未', '甲子'])
  assert.equal(chart.trueSolar, '2000-01-01 23:30')
})

test('早晚子时 ON：23 点后日柱保持当日，按传统夜子时取次日日干起子时', () => {
  const chart = calculateBazi({ year: 2000, month: 1, day: 1, hour: 23, minute: 30, lng: 120, gender: 0, zaoWanZi: true })
  assert.deepEqual(chart.pillars.map(p => p.ganzhi), ['己卯', '丙子', '戊午', '甲子'])
  assert.equal(chart.trueSolar, '2000-01-01 23:30')
})

test('早晚子时 OFF 跨年边界且不提前节气月柱：2000-01-05 23:30 仍为丙子月，1999-12-31 23:30 日柱进位为戊午', () => {
  const crossYear = calculateBazi({ year: 1999, month: 12, day: 31, hour: 23, minute: 30, lng: 120, gender: 0, zaoWanZi: false })
  assert.deepEqual(crossYear.pillars.map(p => p.ganzhi), ['己卯', '丙子', '戊午', '壬子'])
  assert.equal(crossYear.trueSolar, '1999-12-31 23:30')

  const beforeJieQi = calculateBazi({ year: 2000, month: 1, day: 5, hour: 23, minute: 30, lng: 120, gender: 0, zaoWanZi: false })
  assert.equal(beforeJieQi.pillars[1].ganzhi, '丙子')
})

test('静态用神：总分中和但某五行全局占比偏高（如木占 47%）时，不套用财印并喜模板', () => {
  const res = yongShenOf('中和', '木', '火', {}, { 木: 0.47, 火: 0.25, 土: 0.13, 金: 0.05, 水: 0.10 })
  assert.ok(!res.xi.some(item => item.includes('印')), `印星不应再作喜神: ${res.xi}`)
  assert.ok(res.yong.some(item => item.includes('官杀')), `应取官杀制旺: ${res.yong}`)
  assert.ok(res.ji.some(item => item.includes('比劫') || item.includes('印')), `应忌比劫或印枭助旺: ${res.ji}`)
  assert.match(res.note, /47%/)
})
