import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateBazi } from './bazi.js'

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
