const assert = require('node:assert/strict')
const test = require('node:test')
const axios = require('axios')
const router = require('./ai')

const interpret = router.stack.find(layer => layer.route.path === '/interpret').route.stack[0].handle

async function request(t, body, modelContent = '2024年甲辰：传统八字分析') {
  const oldKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'fake-test-key'
  const post = t.mock.method(axios, 'post', async () => ({ data: { choices: [{ message: { content: modelContent } }] } }))
  t.after(() => {
    if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = oldKey
  })
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } }
  await interpret({ body, user: { is_admin: true }, db: { prepare: () => ({ run() {}, get() {} }) } }, res)
  return { res, calls: post.mock.calls }
}

const bazi = ganzhi => ({ type: 'bazi', question: '想了解2024年升学', payload: { daYunList: [{ liuNian: [{ year: 2024, ganzhi }] }] } })

test('排盘中的年干支不正确时，不请求模型', async t => {
  const { res, calls } = await request(t, bazi('丙子'))
  assert.equal(res.statusCode, 400)
  assert.equal(calls.length, 0)
})

test('把排盘中的历史流年明确提供给模型', async t => {
  const { res, calls } = await request(t, bazi('甲辰'))
  assert.equal(res.statusCode, 200)
  assert.match(calls[0].arguments[1].messages[1].content, /2024\s*年：甲辰/)
  assert.match(res.body.content, /2024年甲辰/)
})

test('模型仍写错流年时不返回错误解读', async t => {
  const { res } = await request(t, bazi('甲辰'), '### 2024 年（丙子）\n错误分析')
  assert.equal(res.statusCode, 502)
  assert.doesNotMatch(JSON.stringify(res.body), /错误分析/)
})

test('比赛已结束，结果未知时直接回答无法判断', async t => {
  const { res, calls } = await request(t, {
    type: 'meihua', question: '比赛已经结束，请问 A 和 B 谁赢了？', payload: { ben: { name: '乾' } }
  }, '假定 A 是主队，三天后才见分晓。')
  assert.equal(res.body.content, '无法判断。比赛已结束，卦象不能核验实际赛果。')
  assert.equal(calls.length, 0)
})

test('其他梅花问题要求不补造事实，信息不足时不强断应期', async t => {
  const { calls } = await request(t, { type: 'meihua', question: '最近有什么需要注意？', payload: {} })
  const prompt = calls[0].arguments[1].messages[0].content
  assert.match(prompt, /不得假定.*主队.*先手/)
  assert.match(prompt, /信息不足.*无法判断/)
  assert.match(prompt, /已结束.*不推算.*未来应期/)
})

test('八字提示词包含十神生克校验与多小问逐条作答要求', async t => {
  const { calls } = await request(t, bazi('甲辰'))
  const prompt = calls[0].arguments[1].messages[0].content
  assert.match(prompt, /十神生克校验/)
  assert.match(prompt, /无官杀.*制.*劫.*无劫财夺财|无官杀.*无劫财夺财/)
  assert.match(prompt, /逐条/)
  assert.match(prompt, /漏答最后一问|不遗漏/)
})
