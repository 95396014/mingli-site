import { useMemo, useState, useEffect } from 'react'
import { calculateBazi, GAN_WUXING, ZHI_WUXING, CN_DST_RANGES, withinChinaDst, JIA_ZI, reverseBaziSearch } from '../utils/bazi.js'
import api from '../utils/api.js'
import { useAuthStore } from '../store/auth.js'
import { Link, useNavigate } from 'react-router-dom'
import { REGIONS, PROVINCE_LNG } from '../utils/regions.js'
import { getHistory, saveHistory, deleteHistory, clearHistory } from '../utils/history.js'

const WX_CN = { 金:'金', 木:'木', 水:'水', 火:'火', 土:'土' }
const WX_CLASS = { 金:'wx-jin', 木:'wx-mu', 水:'wx-shui', 火:'wx-huo', 土:'wx-tu' }
const WX_HEX = { 金:'#8a94a3', 木:'#3aa84d', 水:'#2f80ed', 火:'#e64a33', 土:'#c68a3f' }

function SSTag({ children, title, cname }) {
  return <span title={title} className={`tag inline-flex items-center justify-center mx-0.5 ${cname || ''}`}>{children}</span>
}

function PillarCell({ pillar, isDay, dayKong }) {
  const kEmpty = (dayKong || []).includes(pillar.zhi)
  return (
    <div className={`rounded-2xl border ${isDay ? 'border-amber-500 bg-gradient-to-b from-amber-50 via-white to-amber-50 shadow-md ring-2 ring-amber-100' : 'border-ink-200 bg-white'} px-1.5 py-2.5 text-center relative`}>
      <div className="absolute top-1 left-1 text-[10px] text-ink-400 font-medium">{pillar.name}</div>
      <div className="text-[10px] text-ink-400 mt-4">{pillar.naYin || '—'}{kEmpty ? ' 𡈽' : ''}</div>

      {/* 上：天干（大字）+ 十神标签 */}
      <div className="mt-1">
        <div className={`mx-auto mb-0.5 inline-flex items-center gap-1 rounded px-2 py-0.5 ${isDay ? 'bg-amber-100 text-amber-700' : 'bg-ink-50 text-ink-600'} text-[10px]`}>
          <span className={WX_CLASS[GAN_WUXING[pillar.gan]]}>{GAN_WUXING[pillar.gan]}</span>
          <span className="text-ink-300">·</span>
          <span className="font-semibold">{pillar.ganShiShen}</span>
        </div>
      </div>
      <div className={`text-[38px] leading-none font-song my-0.5 ${isDay ? 'text-amber-700' : 'text-primary-800'}`}>
        {pillar.gan}
      </div>

      {/* 中：地支五行标签 + 地支大字 */}
      <div className={`mx-auto my-0.5 inline-flex items-center rounded px-2 py-0.5 ${isDay ? 'bg-amber-50 text-amber-700' : 'bg-ink-50 text-ink-600'} text-[10px]`}>
        <span className={WX_CLASS[ZHI_WUXING[pillar.zhi]]}>{ZHI_WUXING[pillar.zhi]}</span>
      </div>
      <div className={`text-[38px] leading-none font-song my-0.5 ${isDay ? 'text-amber-900' : 'text-ink-900'}`}>
        {pillar.zhi}
      </div>

      {/* 下：藏干 + 十神 + 权重 */}
      <div className="mt-1 border-t border-dashed border-ink-200 pt-1 space-y-0.5 px-1">
        {pillar.cangGan.map((c, i) => (
          <div key={i} className="text-[11px] flex items-center justify-between">
            <span className={`font-bold ${WX_CLASS[c.wuxing]}`}>{c.gan}</span>
            <span className="text-[10px] text-ink-500">{c.shiShen}</span>
            <span className="text-[10px] text-ink-400" style={{padding:'0 3px', borderRadius:4, background:'#fafafa'}}>
              {Math.round(c.weight*100)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function WuXingBar({ score, detail, wx }) {
  const total = Object.values(score).reduce((a,b)=>a+b,0) || 1
  const pct = (score[wx]/total) * 100
  return (
    <div>
      <div className="flex items-center justify-between text-[12px] mb-1">
        <span className={`tag ${WX_CLASS[wx]}`}>{WX_CN[wx]}</span>
        <span className="text-ink-500">{score[wx].toFixed(2)} · {pct.toFixed(0)}%</span>
      </div>
      <div className="h-2.5 rounded-full bg-ink-100 overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{width:`${Math.max(3, pct)}%`, background: WX_HEX[wx]}} />
      </div>
      <div className="text-[10px] text-ink-400 mt-1 leading-snug line-clamp-2">{detail.join(' · ')}</div>
    </div>
  )
}

// 年/月/日/时/分 下拉选项数据
const YEAR_RANGE = Array.from({length: 150}, (_, i) => 1900 + i)
const MONTH_RANGE = Array.from({length: 12}, (_, i) => i + 1)
const HOUR_RANGE = Array.from({length: 24}, (_, i) => i)
const MINUTE_RANGE = Array.from({length: 60}, (_, i) => i)

function daysInMonth(year, month, calendar) {
  if (calendar === 'lunar') return 30
  const d = new Date(year, month, 0)
  return d.getDate()
}

function selectOptions(range, pad = false) {
  return range.map(v => ({ v, l: pad ? String(v).padStart(2,'0') : String(v) }))
}

// 中国主要城市夏令时状态：1986-1991 全国统一执行，自动识别
// 简化处理：所有中国大陆城市统一规则（1986-1991 执行过夏令时）

export default function Bazi() {
  const nav = useNavigate()
  const { user, refreshUser } = useAuthStore()
  const now = new Date()
  const [historyList, setHistoryList] = useState(() => getHistory())
  const [showHistory, setShowHistory] = useState(false)

  // 四柱反查弹窗
  const [showReverse, setShowReverse] = useState(false)
  const [reverseForm, setReverseForm] = useState({ yearGZ:'', monthGZ:'', dayGZ:'', timeGZ:'', startYear:1900, endYear:2100 })
  const [reverseRes, setReverseRes] = useState([])
  const [reverseLoading, setReverseLoading] = useState(false)
  const [reverseTruncated, setReverseTruncated] = useState(false)

  // 根据出生年份自动设定夏令时默认值：中国仅 1986-1991 年间实行过夏令时
  function defaultDstByYear(y) {
    const yr = Number(y) || now.getFullYear()
    return (yr >= 1986 && yr <= 1991) ? 'auto' : 'off'
  }

  const [form, setForm] = useState({
    calendar: 'solar',
    year: now.getFullYear(),
    month: now.getMonth()+1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    lunarLeap: false,
    dstSwitch: defaultDstByYear(now.getFullYear()),
    trueSolar: true,
    zaoWanZi: false,
    lng: 120,
    gender: 0,
    name: '',
    place: '',
    province: '',
    city: '',
    district: '',
  })
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [question, setQuestion] = useState('请综合解读此命：性格、事业财运、感情婚姻、健康、近年走势。')
  const [aiContent, setAiContent] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiErr, setAiErr] = useState('')

  const dayMax = useMemo(() => daysInMonth(+form.year, +form.month, form.calendar), [form.year, form.month, form.calendar])
  const dayRange = useMemo(() => Array.from({length: dayMax}, (_, i) => i + 1), [dayMax])

  const cities = useMemo(() => form.province ? (REGIONS[form.province] || {}) : {}, [form.province])
  const districts = useMemo(() => form.city ? (cities[form.city] || []) : [], [cities, form.city])

  function setProvince(v) {
    setForm(f => ({
      ...f,
      province: v,
      city: '',
      district: '',
      lng: v && PROVINCE_LNG[v] ? PROVINCE_LNG[v] : 120,
      place: v ? v : '',
    }))
  }
  function setCity(v) {
    setForm(f => ({
      ...f,
      city: v,
      district: '',
      place: v ? `${f.province} ${v}` : f.province,
    }))
  }
  function setDistrict(v) {
    setForm(f => ({
      ...f,
      district: v,
      place: v ? `${f.province} ${f.city} ${v}` : (f.city ? `${f.province} ${f.city}` : f.province),
    }))
  }

  const dstHint = useMemo(() => {
    if (form.dstSwitch === 'on')  return '✅ 已强制按夏令时还原（-1小时）'
    if (form.dstSwitch === 'off') return '⏸  未使用夏令时'
    try {
      const d = new Date(+form.year, +form.month-1, +form.day, +form.hour, +form.minute||0)
      return withinChinaDst(d) ? '⚡ 命中 1986-1991 中国夏令时时段（已自动还原 -1h）' : '不涉及夏令时'
    } catch { return '' }
  }, [form.dstSwitch, form.year, form.month, form.day, form.hour, form.minute])

  function onCalc() {
    setLoading(true); setAiContent(''); setAiErr('')
    try {
      const r = calculateBazi({
        year: +form.year, month: +form.month, day: +form.day,
        hour: +form.hour, minute: +form.minute, gender: +form.gender,
        lng: form.trueSolar ? +form.lng : 120,
        calendar: form.calendar,
        lunarLeap: !!form.lunarLeap,
        dstSwitch: form.dstSwitch,
        zaoWanZi: !!form.zaoWanZi,
        name: form.name,
        place: form.place,
      })
      setResult(r)
      // 保存到排盘记录
      setHistoryList(saveHistory(r))
    } catch (e) {
      alert('排盘失败：' + e.message)
    } finally { setLoading(false) }
  }

  function loadFromHistory(rec) {
    setForm(f => ({
      ...f,
      year: +rec.solarStr?.split('-')[0] || f.year,
      month: +rec.solarStr?.split('-')[1] || f.month,
      day: +rec.solarStr?.split(' ')[0]?.split('-')[2] || f.day,
      hour: +(rec.solarStr?.split(' ')[1]?.split(':')[0] || f.hour),
      minute: +(rec.solarStr?.split(' ')[1]?.split(':')[1] || f.minute),
      name: rec.name === '匿名' ? '' : rec.name,
      gender: rec.gender?.includes('坤') ? 1 : 0,
      place: rec.place || '',
    }))
    setResult(null)
    setShowHistory(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function deleteRecord(id) {
    setHistoryList(deleteHistory(id))
  }

  function clearAllHistory() {
    if (confirm('确定清空所有排盘记录吗？')) {
      clearHistory()
      setHistoryList([])
    }
  }

  async function onAi() {
    if (!user) { if (confirm('请先登录后使用 AI 解读')) nav('/login'); return }
    setAiLoading(true); setAiErr(''); setAiContent('')
    try {
      await refreshUser()
    } catch {}
    try {
      const { data } = await api.post('/ai/interpret', { type:'bazi', payload: result, question })
      setAiContent(data.content)
    } catch (e) {
      let msg = ''
      const status = e.response?.status
      const rawData = e.response?.data
      if (typeof rawData === 'object' && rawData?.error) {
        msg = rawData.error
      } else if (typeof rawData === 'string' && rawData.startsWith('<!')) {
        msg = '服务器暂时不可用 (502)，请稍后重试'
      } else if (e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT') {
        msg = '请求超时，请稍后重试'
      } else if (status === 402) {
        msg = rawData?.error || '额度不足，请开通会员或购买次数'
      } else if (status) {
        msg = `服务器错误 (${status})，请稍后重试`
      } else {
        msg = `网络错误：${e.message || '未知错误'}`
      }
      setAiErr(msg)
    }
    finally { setAiLoading(false) }
  }

  function toggleOpt(key, exclusive) {
    if (key === 'dst') {
      // 夏令时三态循环：off → auto → on → off
      setForm({
        ...form,
        dstSwitch: form.dstSwitch === 'off' ? 'auto' : (form.dstSwitch === 'auto' ? 'on' : 'off')
      })
    } else if (exclusive) {
      // 真太阳时、早晚子时：这两个是二元开关，普通 toggle
      // 旧代码错误地把 trueSolar/zaoWanZi 当作互斥单选（一次只能开一个），
      // 导致点"真太阳时 OFF"时先被设 false，紧接着又在单选分支里强制设成 true。
      // 正确行为：彼此独立 toggle
      setForm({
        ...form,
        [key]: !form[key],
        // 开关非夏令时就把强制夏令时关掉（auto/on 会加/减 1h 影响排盘，但不影响真太阳时和早晚子时并存）
        dstSwitch: key === 'dst' ? form.dstSwitch : form.dstSwitch
      })
    } else {
      setForm({ ...form, [key]: !form[key] })
    }
  }

  return (
    <div className="pb-4">
      {/* 输入卡 - yrydai 风格：一行一输入项 */}
      <div className="paper-card p-0 mb-3 overflow-hidden">
        {/* 顶部标题条 + 农历/阳历切换 */}
        <div className="bg-gradient-to-r from-[#00b3a0] to-[#00c9b3] text-white">
          <div className="grid grid-cols-2">
            {[
              { k:'solar', l:'公历 / 阳历' },
              { k:'lunar', l:'农历 / 阴历' },
            ].map(o => (
              <button key={o.k} type="button"
                onClick={()=>setForm({...form, calendar: o.k})}
                className={`py-3 font-song font-bold text-[15px] transition ${form.calendar===o.k ? 'bg-white text-[#009e8d] shadow-inner' : 'text-white/90'}`}>
                {o.l}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4">
          {/* 客户名称 */}
          <div className="flex items-center justify-between py-3 border-b border-ink-100">
            <span className="text-[15px] font-medium text-ink-800">客户名称</span>
            <input className="!border-0 !bg-transparent !p-0 text-right text-[14px] text-ink-500 placeholder:text-ink-300 focus:!ring-0 w-48"
              placeholder="请输入名称(选填)" value={form.name}
              onChange={e=>setForm({...form, name:e.target.value})} />
          </div>

          {/* 选择性别 */}
          <div className="flex items-center justify-between py-3 border-b border-ink-100">
            <span className="text-[15px] font-medium text-ink-800">选择性别</span>
            <div className="flex items-center gap-5">
              {[{v:0,l:'男'},{v:1,l:'女'}].map(o => (
                <label key={o.v} className="inline-flex items-center gap-2 text-[14px] text-ink-700 cursor-pointer select-none"
                  onClick={() => setForm({...form, gender: o.v})}>
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${+form.gender===o.v ? 'border-[#00b3a0]' : 'border-ink-300'}`}>
                    {+form.gender===o.v && <span className="w-2.5 h-2.5 rounded-full bg-[#00b3a0]" />}
                  </span>
                  {o.l}
                </label>
              ))}
            </div>
          </div>

          {/* 出生时间 */}
          <div className="flex items-center justify-between py-3 border-b border-ink-100"
               onClick={()=>document.getElementById('bazi-time-btn')?.click()}>
            <span className="text-[15px] font-medium text-ink-800">出生时间</span>
            <div className="flex items-center gap-2">
              <span className="text-[14px] text-ink-500">
                {form.calendar === 'solar'
                  ? `${form.year}年${form.month}月${form.day}日 ${String(form.hour).padStart(2,'0')}:${String(form.minute).padStart(2,'0')}`
                  : `农历${form.year}年${form.lunarLeap?'闰':''}${form.month}月${form.day}日 ${String(form.hour).padStart(2,'0')}:${String(form.minute).padStart(2,'0')}`}
              </span>
              <span className="text-ink-300">›</span>
            </div>
          </div>

          {/* 时间下拉选择 */}
          <div id="bazi-time-inputs" className="pb-3 border-b border-ink-100">
            <div className="grid grid-cols-3 gap-2 pt-3">
              <label><span className="field-label">{form.calendar==='solar'?'公历年':'农历年'}</span>
                <select className="field" value={form.year} onChange={e=>{
                  const y = +e.target.value
                  setForm(f => ({
                    ...f,
                    year: y,
                    // 切换年份时：如果当前是自动模式（'auto'或'off'非手动on），随年份自动调整夏令时开关
                    dstSwitch: (f.dstSwitch === 'on') ? 'on' : defaultDstByYear(y)
                  }))
                }}>
                  {YEAR_RANGE.map(y=><option key={y} value={y}>{y}</option>)}
                </select>
              </label>
              <label><span className="field-label">{form.calendar==='solar'?'公历月':'农历月'}</span>
                <select className="field" value={form.month} onChange={e=>setForm({...form, month:+e.target.value})}>
                  {MONTH_RANGE.map(m=><option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label><span className="field-label">{form.calendar==='solar'?'公历日':'农历日'}</span>
                <select className="field" value={form.day} onChange={e=>setForm({...form, day:+e.target.value})}>
                  {dayRange.map(d=><option key={d} value={d}>{d}</option>)}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <label><span className="field-label">时辰（24小时制）</span>
                <select className="field" value={form.hour} onChange={e=>setForm({...form, hour:+e.target.value})}>
                  {HOUR_RANGE.map(h=><option key={h} value={h}>{String(h).padStart(2,'0')} 时（{['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥'][Math.floor(((h+1)%24)/2)]}时）</option>)}
                </select>
              </label>
              <label><span className="field-label">分钟</span>
                <select className="field" value={form.minute} onChange={e=>setForm({...form, minute:+e.target.value})}>
                  {MINUTE_RANGE.map(m=><option key={m} value={m}>{String(m).padStart(2,'0')}</option>)}
                </select>
              </label>
            </div>
            {form.calendar === 'lunar' && (
              <label className="inline-flex items-center gap-2 mt-2 text-[13px] text-ink-700">
                <input type="checkbox" className="!w-4 !h-4" checked={!!form.lunarLeap}
                  onChange={e=>setForm({...form, lunarLeap: e.target.checked})}/> 闰月
              </label>
            )}
          </div>

          {/* 出生地点：省/市/区县 三级联动 */}
          <div className="py-3 border-b border-ink-100">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[15px] font-medium text-ink-800 shrink-0">出生地点</span>
              <span className="flex-1 text-right text-[13px] text-ink-400 truncate">{form.place || '未选择'}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select className="field" value={form.province} onChange={e=>setProvince(e.target.value)}>
                <option value="">选择省</option>
                {Object.keys(REGIONS).map(p=><option key={p} value={p}>{p}</option>)}
              </select>
              <select className="field" value={form.city} onChange={e=>setCity(e.target.value)} disabled={!form.province}>
                <option value="">选择市</option>
                {Object.keys(cities).map(c=><option key={c} value={c}>{c}</option>)}
              </select>
              <select className="field" value={form.district} onChange={e=>setDistrict(e.target.value)} disabled={!form.city}>
                <option value="">选择区/县</option>
                {districts.map(d=><option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2 mt-2">
              <span className="text-[12px] text-ink-500">经度：</span>
              <input type="number" step="0.01" className="!border !border-ink-200 !rounded-lg !px-2 !py-1 text-[12px] text-ink-600 w-24"
                value={form.lng} onChange={e=>setForm({...form, lng: e.target.value})}
                title="可手动修正经度" />
              <span className="text-[11px] text-ink-400">（每差1° ≈ ±4分钟）</span>
            </div>
          </div>

          {/* 选项行：真太阳时 / 早晚子时 / 夏令时 + 四柱反查 */}
          <div className="flex items-center justify-between py-4 flex-wrap gap-3">
            <div className="flex items-center gap-4 flex-wrap">
              {[
                { key:'trueSolar', label:'真太阳时', checked: form.trueSolar, modeText: form.trueSolar ? 'ON' : 'OFF' },
                { key:'zaoWanZi', label:'早晚子时', checked: form.zaoWanZi, modeText: form.zaoWanZi ? 'ON' : 'OFF' },
                {
                  key:'dst',
                  label:'夏令时',
                  checked: form.dstSwitch !== 'off',
                  modeText: form.dstSwitch === 'on' ? '强制' : (form.dstSwitch === 'auto' ? '自动' : 'OFF')
                },
              ].map(opt => (
                <label key={opt.key} className={`inline-flex items-center gap-2 text-[14px] cursor-pointer px-3 py-1.5 rounded-full border transition ${opt.checked ? 'bg-[#e6f8f5] border-[#00b3a0] text-[#00b3a0]' : 'bg-white border-ink-200 text-ink-600'}`}
                       onClick={()=>toggleOpt(opt.key, true)}>
                  <span className={`relative w-9 h-5 rounded-full transition ${opt.checked ? 'bg-[#00b3a0]' : 'bg-ink-200'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${opt.checked ? 'left-[18px]' : 'left-0.5'}`} />
                  </span>
                  <span className="font-medium">{opt.label}</span>
                  <span className={`text-[10px] font-bold ${opt.checked ? 'text-[#00b3a0]' : 'text-ink-400'}`}>
                    {opt.modeText}
                  </span>
                </label>
              ))}
            </div>
            <button type="button" className="px-4 py-1.5 rounded-md bg-[#00b3a0] text-white text-[13px] font-medium hover:bg-[#00a08f] transition"
              onClick={()=>setShowReverse(true)}>
              四柱反查
            </button>
          </div>

          {/* 提示 */}
          <div className="text-[11px] text-ink-400 leading-relaxed mb-3">
            {dstHint !== '不涉及夏令时' && form.dstSwitch !== 'off' && <span>· {dstHint}<br/></span>}
            · 当前经度东经 {form.lng}°（真太阳时每差 1° ≈ ±4 分钟）
          </div>
        </div>

        {/* 开始排盘按钮 */}
        <button className="w-full py-4 bg-gradient-to-r from-[#00b3a0] to-[#00c9b3] text-white text-[17px] font-song font-bold tracking-wider hover:from-[#00a08f] hover:to-[#00b8a4] transition disabled:opacity-60"
          onClick={onCalc} disabled={loading} id="bazi-time-btn">
          {loading ? '排盘中…' : '开 始 排 盘'}
        </button>

        {/* 排盘记录按钮 */}
        <button className="w-full py-4 mt-2 bg-[#f6f2ec] text-ink-700 text-[16px] font-bold tracking-wider border-t border-ink-100 hover:bg-ink-50 transition"
          onClick={()=>{
            if (!user) { if (confirm('请先登录后查看排盘记录（记录已保存在本机，登录后可跨设备同步）')) nav('/login'); return }
            setShowHistory(true)
          }}>
          排 盘 记 录 {historyList.length > 0 && <span className="text-[#00b3a0] ml-1">({historyList.length})</span>}
        </button>
      </div>

      {/* 排盘记录弹窗 */}
      {showHistory && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={()=>setShowHistory(false)}>
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[80vh] overflow-hidden flex flex-col" onClick={e=>e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-ink-100">
              <h3 className="font-bold text-[16px] text-ink-900">📜 排盘记录（{historyList.length}）</h3>
              <div className="flex items-center gap-2">
                {historyList.length > 0 && (
                  <button onClick={clearAllHistory} className="text-[12px] text-red-500 hover:text-red-700 px-2">清空</button>
                )}
                <button onClick={()=>setShowHistory(false)} className="text-[12px] text-ink-400 hover:text-ink-700 px-2">关闭</button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {historyList.length === 0 && (
                <div className="text-center text-ink-400 py-12 text-[14px]">暂无排盘记录</div>
              )}
              {historyList.map(rec => (
                <div key={rec.id} className="p-3 rounded-xl bg-ink-50 border border-ink-100 hover:border-[#00b3a0] transition cursor-pointer"
                     onClick={()=>loadFromHistory(rec)}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-[14px] text-ink-800">{rec.name} · {rec.gender}</span>
                    <span className="text-[11px] text-ink-400">{new Date(rec.savedAt).toLocaleString('zh-CN')}</span>
                  </div>
                  <div className="text-[12px] text-ink-600 space-y-0.5">
                    <div>🕐 {rec.solarStr}</div>
                    {rec.place && <div>📍 {rec.place}</div>}
                    <div>🀄 {rec.dayGan}{rec.dayZhi} · {rec.shengXiao} · 日主旺衰：{rec.wangLevel}</div>
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-ink-100">
                    <div className="flex gap-2">
                      {rec.pillars.map(p => (
                        <span key={p.key} className="inline-flex items-center justify-center w-6 h-6 rounded bg-white text-[11px] font-bold text-ink-700 border border-ink-200">{p.gan}{p.zhi}</span>
                      ))}
                    </div>
                    <button onClick={(e)=>{e.stopPropagation(); deleteRecord(rec.id)}} className="text-[11px] text-red-400 hover:text-red-600">删除</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 四柱反查弹窗 */}
      {showReverse && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={()=>setShowReverse(false)}>
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[85vh] overflow-hidden flex flex-col" onClick={e=>e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-ink-100">
              <h3 className="font-bold text-[16px] text-ink-900">🔍 四柱反查</h3>
              <button onClick={()=>setShowReverse(false)} className="text-[12px] text-ink-400 hover:text-ink-700 px-2">关闭</button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <div className="text-[12px] text-ink-500 leading-relaxed">
                输入已知四柱（可留空表示通配），系统在 1900-2100 年间反推所有可能的公历出生日期。
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { k:'yearGZ', label:'年柱' },
                  { k:'monthGZ', label:'月柱' },
                  { k:'dayGZ', label:'日柱' },
                  { k:'timeGZ', label:'时柱' },
                ].map(item => (
                  <label key={item.k} className="block">
                    <span className="field-label text-[11px]">{item.label}</span>
                    <select className="field text-[13px]"
                      value={reverseForm[item.k]} onChange={e=>setReverseForm({...reverseForm, [item.k]:e.target.value})}>
                      <option value="">— 不限 —</option>
                      {JIA_ZI.map(gz => <option key={gz} value={gz}>{gz}</option>)}
                    </select>
                  </label>
                ))}
                <label className="block">
                  <span className="field-label text-[11px]">起始年</span>
                  <input type="number" className="field text-[13px]" value={reverseForm.startYear}
                    onChange={e=>setReverseForm({...reverseForm, startYear:+e.target.value})} />
                </label>
                <label className="block">
                  <span className="field-label text-[11px]">结束年</span>
                  <input type="number" className="field text-[13px]" value={reverseForm.endYear}
                    onChange={e=>setReverseForm({...reverseForm, endYear:+e.target.value})} />
                </label>
              </div>
              <button className="w-full py-3 bg-gradient-to-r from-[#00b3a0] to-[#00c9b3] text-white text-[15px] font-bold rounded-lg"
                disabled={reverseLoading}
                onClick={()=>{
                  setReverseLoading(true)
                  // 用 setTimeout 让 UI 先渲染 loading 状态，避免大数据量阻塞
                  setTimeout(()=>{
                    const { list, truncated } = reverseBaziSearch(reverseForm)
                    setReverseRes(list)
                    setReverseTruncated(truncated)
                    setReverseLoading(false)
                  }, 50)
                }}>
                {reverseLoading ? '搜索中…' : '开始反查'}
              </button>

              {reverseRes.length > 0 && (
                <div className="text-[12px] text-ink-500">
                  共找到 <b className="text-[#00b3a0]">{reverseRes.length}</b> 个可能日期
                  {reverseTruncated && <span className="ml-2 text-amber-600">（结果过多，仅显示前 2000 条，请缩小年份范围）</span>}
                </div>
              )}

              <div className="space-y-2 max-h-[40vh] overflow-y-auto pr-1">
                {reverseRes.map((r, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-ink-50 border border-ink-100">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-[14px] text-ink-800">
                        {r.year}-{String(r.month).padStart(2,'0')}-{String(r.day).padStart(2,'0')} 周{r.weekday}
                      </span>
                      <button className="text-[11px] px-2 py-1 rounded bg-[#00b3a0] text-white"
                        onClick={()=>{
                          setForm(f=>({...f, year:r.year, month:r.month, day:r.day, hour:r.timeList[0]?.zhi==='子'?23:0, minute:0}))
                          setShowReverse(false)
                        }}>
                        载入
                      </button>
                    </div>
                    <div className="text-[12px] text-ink-600 mb-1">农历：{r.lunar}</div>
                    <div className="flex gap-2 mb-1.5">
                      {['yearGZ','monthGZ','dayGZ'].map(k => (
                        <span key={k} className="inline-flex items-center justify-center w-9 h-6 rounded bg-white text-[11px] font-bold text-ink-700 border border-ink-200">
                          {r[k]}
                        </span>
                      ))}
                    </div>
                    {r.timeList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {r.timeList.map(t => (
                          <span key={t.zhi} className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[11px] border border-amber-100">
                            {t.zhi}时 {t.ganzhi}（{t.hour}）
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {reverseRes.length === 0 && !reverseLoading && (
                  <div className="text-center text-ink-400 py-8 text-[13px]">尚未搜索或没有找到匹配日期</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {!result && (
        <div className="paper-card p-4 text-center text-ink-500 text-[13px]">
          📜 请输入出生年月日时，点击「开始排盘」<br />
          <span className="text-[11px] text-ink-400 mt-1 block">推荐使用真太阳时校正（出生地经度越准越好）</span>
        </div>
      )}

      {result && <>
        {/* 基础信息 - 问真风格顶部八字标题条 */}
        <div className="paper-card p-4 mb-3">
          <div className="flex items-start justify-between mb-2.5 flex-wrap gap-2">
            <div>
              <div className="text-[12px] text-ink-600 font-medium tracking-wide">
                {result.meta.name ? <span className="mr-2">{result.meta.name}</span> : null}
                {result.meta.genderText}
                {result.meta.place ? <span className="ml-2">· 出生地 {result.meta.place}</span> : null}
              </div>
              <div className="text-[11px] text-ink-500 mt-1 leading-relaxed">
                生肖属{result.shengXiao} · {result.lunarStr}<br />
                {result.meta.calendar === 'lunar' ? '农历输入，已换算公历：' : '公历：'}{result.solarStr}
              </div>
              <div className="font-song font-bold text-[16px] text-ink-900 mt-1">
                日主：<span className="text-primary-700">{result.dayGan}</span>{result.dayZhi}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-ink-500">旺衰综合：<b className="text-primary-700">{result.wangLevel}</b></div>
              <div className="text-[10px] text-ink-400 mt-0.5">令·{result.deLingScore.toFixed(1)}  地·{result.deDiScore.toFixed(1)}  助·{result.deZhuScore.toFixed(1)} = <b>{result.totalWangScore.toFixed(1)}</b></div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <div className="bg-ink-50 rounded px-2 py-1.5"><span className="text-ink-500">日历：</span>{result.meta.calendar==='lunar' ? '农历'+(result.meta.lunarLeap?'（闰）':'') : '公历'}</div>
            <div className="bg-ink-50 rounded px-2 py-1.5"><span className="text-ink-500">夏令时：</span>{result.meta.dstApplied ? `已还原 (${result.dstAdjustMin}分)` : (result.meta.dstSwitch==='off'?'关闭':'未启用')}</div>
            <div className="bg-ink-50 rounded px-2 py-1.5"><span className="text-ink-500">真太阳时：</span>{result.trueSolar}（经度 {result.meta.lng}°，修正 {result.tzAdjustMin>=0?'+':''}{result.tzAdjustMin}分）</div>
            <div className="bg-ink-50 rounded px-2 py-1.5"><span className="text-ink-500">起运：</span>{result.qiYunAgeText} · {result.qiYunDate}</div>
            <div className="bg-ink-50 rounded px-2 py-1.5 col-span-2"><span className="text-ink-500">月令：</span>{result.monthWX} · 坐{result.wangStatus.label} &nbsp;|&nbsp; 节气：{result.solarTerm || '-'} &nbsp;|&nbsp; 下一节气：{result.nextSolarTerm || '-'}（{result.nextSolarTermDate || '-'}）</div>
          </div>
        </div>

        {/* 四柱 - 问真风格四列大卡 */}
        <div className="paper-card p-3 mb-3">
          <div className="flex items-center justify-between mb-2 px-1 flex-wrap gap-2">
            <div className="font-song font-bold text-primary-800">四柱干支 · 藏干 · 十神 · 纳音 · 空亡</div>
            <div className="text-[10px] text-ink-500">
              日空 {result.dayKong.map(z=><SSTag key={'d'+z} cname="wx-tu">{z}</SSTag>)} &nbsp;
              年空 {result.yearKong.map(z=><SSTag key={'y'+z} cname="wx-mu">{z}</SSTag>)}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {result.pillars.map((p,i) => <PillarCell key={i} pillar={p} isDay={p.key==='day'} dayKong={result.dayKong} />)}
          </div>
        </div>

        {/* 五行 + 旺衰 */}
        <div className="paper-card p-4 mb-3">
          <div className="font-song font-bold text-[15px] text-ink-900 mb-3 flex items-center gap-2">
            <span className="tag wx-huo">五行分布</span>
            <span className="text-[11px] text-ink-500">（天干 1.0 分 + 藏干按权重折算）</span>
          </div>
          <div className="space-y-2.5">
            {['木','火','土','金','水'].map(wx => (
              <WuXingBar key={wx} score={result.wxScore} detail={result.wxDetail[wx]} wx={wx} />
            ))}
          </div>
          <div className="mt-4 p-3 rounded-xl bg-gradient-to-br from-amber-50 via-white to-primary-50 border border-amber-100">
            <div className="font-song font-bold text-primary-800 mb-1.5">日主旺衰判定 · 得令 · 得地 · 得助</div>
            <div className="grid grid-cols-3 gap-2 text-[12px] mb-2">
              <div className="bg-white rounded-lg p-2 text-center shadow-sm">
                <div className="text-ink-400 text-[10px]">得令（月令）</div>
                <div className="font-bold text-ink-800 text-[15px]">{result.deLingScore.toFixed(1)}</div>
                <div className="text-[9px] text-ink-400 mt-0.5 leading-snug">生我+2.0 / 同我+1.5<br/>我生-1.0 / 克我-2.0</div>
              </div>
              <div className="bg-white rounded-lg p-2 text-center shadow-sm">
                <div className="text-ink-400 text-[10px]">得地（地支藏干）</div>
                <div className="font-bold text-ink-800 text-[15px]">{result.deDiScore.toFixed(1)}</div>
                <div className="text-[9px] text-ink-400 mt-0.5 leading-snug">同类 × 权重 全取<br/>生我 × 权重 × 60%</div>
              </div>
              <div className="bg-white rounded-lg p-2 text-center shadow-sm">
                <div className="text-ink-400 text-[10px]">得助（天干同类）</div>
                <div className="font-bold text-ink-800 text-[15px]">{result.deZhuScore.toFixed(1)}</div>
                <div className="text-[9px] text-ink-400 mt-0.5 leading-snug">同类天干 +1.0 / 个<br/>生我天干 +0.5 / 个</div>
              </div>
            </div>
            <div className="text-[11px] text-ink-500 mb-1.5 leading-relaxed bg-amber-50/60 rounded-lg px-2 py-1">
              📌 打分规则：综合分 = 得令 + 得地 + 得助。高于4.5偏旺 / 高于2.5略旺 / 高于-1中和 / 高于-3略弱 / ≤-3偏弱。旺相休囚死定义为：<b>同我者旺、生我者相、我生者休、克我者囚、我克者死</b>。
            </div>
            <div className="text-[12px] text-ink-700 leading-relaxed">
              日主 <b className="text-primary-700">{result.dayGan}</b>（{GAN_WUXING[result.dayGan]}），生于 <b>{result.monthWX}</b> 月 → 月令「{result.wangStatus.label}」（{result.wangStatus.note}）；综合判定为「<b className="text-primary-700">{result.wangLevel}</b>」。
            </div>
          </div>
        </div>

        {/* 十神分布 */}
        <div className="paper-card p-4 mb-3">
          <div className="font-song font-bold text-[15px] text-ink-900 mb-2"><span className="tag wx-mu">十神分布</span> · 比肩/劫财（同类）→ 食伤 → 财 → 官杀 → 印枭（生身）</div>
          <div className="grid grid-cols-5 gap-2">
            {['比肩','劫财','食神','伤官','偏财','正财','七杀','正官','偏印','正印'].map(s => (
              <div key={s} className="text-center rounded-lg bg-ink-50 py-2">
                <div className="text-[10px] text-ink-500">{s}</div>
                <div className="font-bold text-ink-800 text-[14px] mt-0.5">{(result.shiShenCount[s]||0).toFixed(2)}</div>
              </div>
            ))}
          </div>
        </div>

        {/* 格局 + 用神喜忌 */}
        <div className="paper-card p-4 mb-3">
          <div className="font-song font-bold text-[15px] text-ink-900 mb-3 flex items-center gap-2">
            <span className="tag wx-huo">格局 · 用神喜忌</span>
            <span className="text-[11px] text-ink-500">（月令取格 + 扶抑用神，简易版供参考）</span>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-primary-200 bg-gradient-to-br from-primary-50 via-white to-white p-3.5">
              <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                <span className="font-bold text-[14px] font-song text-primary-800">命局格局</span>
                {result.geju.isTouChu && <span className="tag wx-mu text-[10px]">月令透干</span>}
                {result.geju.allTouChu?.length > 0 && <span className="tag wx-shui text-[10px]">全盘透干</span>}
                {result.geju.sub?.length > 0 && result.geju.sub.slice(0,2).map(s => (
                  <span key={s} className="tag wx-shui text-[10px]">{s}</span>
                ))}
              </div>
              <div className="font-song text-[20px] text-primary-700 mb-1.5 font-bold">{result.geju.main}</div>
              <div className="text-[12.5px] text-ink-700 leading-[1.8]">{result.geju.detail}</div>
              {result.geju.allTouChu?.length > 0 && (
                <div className="mt-2 pt-2 border-t border-primary-100">
                  <div className="text-[12px] text-ink-600 mb-1 font-medium">📋 透干详情：</div>
                  {result.geju.allTouChu.map((t, i) => (
                    <div key={i} className="text-[11.5px] text-ink-700 mb-0.5">
                      <span className="font-semibold text-primary-700">{t.shiShen}</span>
                      <span className="text-ink-400">：</span>
                      <span>{t.fromZhi}藏{t.gan}</span>
                      <span className="text-ink-400"> → </span>
                      <span className="text-amber-700 font-semibold">{t.touGan.join('、')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white p-3.5">
              <div className="font-bold text-[14px] font-song text-amber-800 mb-2">用神 · 喜神 · 忌神</div>
              <div className="space-y-1.5 text-[12.5px]">
                <div className="flex items-start gap-2">
                  <span className="tag wx-huo !text-[11px] shrink-0 mt-0.5">用神</span>
                  <div className="text-ink-800">{result.yongShen.yong.join(' / ')}</div>
                </div>
                <div className="flex items-start gap-2">
                  <span className="tag wx-mu !text-[11px] shrink-0 mt-0.5">喜神</span>
                  <div className="text-ink-800">{result.yongShen.xi.join(' / ')}</div>
                </div>
                <div className="flex items-start gap-2">
                  <span className="tag wx-jin !text-[11px] shrink-0 mt-0.5">忌神</span>
                  <div className="text-ink-800">{result.yongShen.ji.join(' / ')}</div>
                </div>
              </div>
              <div className="mt-2.5 text-[12px] text-ink-700 leading-[1.8] border-t border-amber-100 pt-2">
                {result.yongShen.note}
              </div>
            </div>
          </div>

          {/* 华盖贵人 */}
          {result.huaGai && result.huaGai.exists && (
            <div className="mt-3 p-2.5 rounded-lg bg-purple-50 border border-purple-200">
              <div className="flex items-center gap-2 text-[12px]">
                <span className="tag !bg-purple-100 !text-purple-700 text-[10px]">🌟 华盖贵人</span>
                <span className="text-purple-700 font-medium">{result.huaGai.desc}</span>
              </div>
            </div>
          )}
        </div>

        {/* 大运 + 流年 */}
        <div className="paper-card p-4 mb-3">
          <div className="flex items-center justify-between mb-3">
            <div className="font-song font-bold text-[15px] text-ink-900"><span className="tag wx-shui">大运 · 流年</span></div>
            <div className="text-[11px] text-ink-500">{result.qiYunAgeText}起运 · 每十年一换</div>
          </div>
          <div className="space-y-2.5">
            {result.daYunList.map(dy => (
              <details key={dy.idx} className="rounded-xl border border-ink-200 overflow-hidden" open={dy.idx < 2}>
                <summary className="px-3 py-2.5 bg-gradient-to-r from-ink-50 to-white cursor-pointer list-none">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="tag wx-tu">第{dy.idx+1}运</span>
                      <div className="flex items-center gap-3 text-[12px] text-ink-500 shrink-0">
                        <span>起运年龄：<b className="text-ink-700">{dy.startAge}-{dy.endAge}岁</b></span>
                      </div>
                    </div>
                    <span className="text-ink-400 text-[12px] shrink-0 ml-2">▾</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-1.5 text-[12px]">
                    <div className="flex items-center gap-1.5 rounded-lg bg-[#fff9f3] px-2 py-1 border border-amber-100">
                      <span className="text-ink-400 shrink-0">大运干支：</span>
                      <span className="font-song text-[22px] text-primary-700 leading-none">{dy.ganzhi}</span>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-lg bg-[#f3f9ff] px-2 py-1 border border-blue-100">
                      <span className="text-ink-400 shrink-0">起运年份：</span>
                      <span className="font-bold text-ink-800">{dy.startYear} 年 — {dy.endYear} 年</span>
                    </div>
                  </div>
                </summary>
                <div className="p-2.5 border-t border-ink-100 bg-white">
                  <div className="text-[10px] text-ink-400 mb-1.5">流年（10年逐年 · 列：流年干支 / 公历年份 / 虚岁）</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {dy.liuNian.map(ln => (
                      <div key={ln.year} className="text-center rounded-md bg-ink-50 py-1.5">
                        <div className="text-[10px] text-ink-400">{ln.year}年</div>
                        <div className="font-song font-bold text-ink-800 text-[12px] mt-0.5">{ln.ganzhi}</div>
                        <div className="text-[10px] text-ink-400">{ln.age}岁</div>
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            ))}
          </div>
        </div>

        {/* AI 解读 */}
        <div className="paper-card p-4 mb-3">
          <div className="flex items-center justify-between mb-2">
            <div className="font-song font-bold text-[15px] text-ink-900"><span className="tag wx-mu">🤖 AI 深度解读（DeepSeek）</span></div>
            <button onClick={onAi} className="btn-zhusha !py-2 !px-4 text-[13px]" disabled={aiLoading}>
              {aiLoading ? '解读中…' : '开始 AI 解读'}
            </button>
          </div>
          {user && (
            <div className="flex items-center gap-2 mb-2 text-[12px]">
              {user.is_admin && <span className="tag wx-shui text-[10px]">管理员</span>}
              {!user.is_admin && user.is_vip && user.vip_expire_at && user.vip_expire_at > Date.now() && <span className="tag wx-huo text-[10px]">VIP会员</span>}
              {!user.is_admin && !(user.is_vip && user.vip_expire_at && user.vip_expire_at > Date.now()) && (user.ai_credits > 0) && <span className="tag wx-tu text-[10px]">已购单次额度</span>}
              {!user.is_admin && !(user.is_vip && user.vip_expire_at && user.vip_expire_at > Date.now()) && user.ai_credits === 0 && <span className="tag wx-jin text-[10px]">未开通</span>}
              <span className="text-ink-500">额度：</span>
              <b className="text-primary-700">
                {user.is_admin ? '无限' : (
                  (user.is_vip && user.vip_expire_at && user.vip_expire_at > Date.now())
                    ? `今日 ${Math.max(0, 3 - (user.free_daily_used||0))}/3${(user.ai_credits||0) > 0 ? ` · 单次 ${user.ai_credits}` : ''}`
                    : `单次 ${user.ai_credits || 0} 次`
                )}
              </b>
              <button onClick={() => refreshUser()} className="text-[10px] text-ink-400 hover:text-primary-600 ml-1">🔄 刷新</button>
            </div>
          )}
          <textarea className="field min-h-[88px] mb-2 text-[13px]" placeholder="想问什么？可留空使用默认模板"
            value={question} onChange={e=>setQuestion(e.target.value)} />
          {aiErr && <div className="mb-2 p-3 rounded-lg bg-red-50 text-red-700 text-[13px] border border-red-100">⚠️ {aiErr}</div>}
          {aiLoading && <div className="p-3 rounded-lg bg-amber-50 text-amber-700 text-[12px] border border-amber-100">🧘 正在请命理先生解盘，大约需要 10~20 秒，请稍候…</div>}
          {aiContent && (
            <div className="p-4 rounded-xl bg-gradient-to-br from-amber-50/50 via-white to-primary-50/40 border border-primary-100 text-[13.5px] leading-[1.9] text-ink-800 whitespace-pre-wrap font-song">
              {aiContent}
            </div>
          )}
        </div>
      </>}
    </div>
  )
}
