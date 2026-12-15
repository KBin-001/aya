import {
  IncrementalSearch,
  isRepeatedChar,
  isSearchChar,
} from '../src/renderer/main/components/file/lib/incrementalSearch'

let failed = 0
function eq(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failed++
    console.log(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`)
  } else {
    console.log(`ok   ${label} = ${JSON.stringify(actual)}`)
  }
}

// 模拟连续按键（间隔 < 600ms 视为同一次输入）
function type(search, names, current, chars, gap = 100) {
  let t = 0
  let idx = current
  for (const ch of chars) {
    t += gap
    search.push(ch, t)
    const found = search.find(names, idx)
    if (found !== -1) idx = found
  }
  return idx
}

// A. 第一次敲 b 选中第一个 b 开头的项
{
  const names = ['b.txt', 'bob.txt', 'bar.txt', 'bca.txt']
  const s = new IncrementalSearch()
  eq(type(s, names, -1, ['b']), 0, 'A: b -> 第一个 b 开头')
}

// B. 逐步收窄到 bca
{
  const names = ['b.txt', 'bob.txt', 'bar.txt', 'bca.txt']
  const s = new IncrementalSearch()
  eq(type(s, names, -1, ['b', 'c', 'a']), 3, 'B: bca -> 收窄锁定')
  eq(s.text, 'bca', 'B: 缓冲内容')
}

// C. 连按同一个字母在 b 开头的项之间轮换（没有 bb 开头的项）
{
  const names = ['bar.txt', 'bob.txt', 'bcd.txt']
  const s = new IncrementalSearch()
  eq(type(s, names, -1, ['b', 'b', 'b']), 2, 'C: bbb -> 轮换到第三项')
  eq(type(s, names, 2, ['b']), 0, 'C: 末尾再按 b 回绕到第一项')
}

// D. 存在 bb 开头时第二次按 b 直接跳过去
{
  const names = ['bar.txt', 'bb.txt', 'bob.txt']
  const s = new IncrementalSearch()
  eq(type(s, names, -1, ['b', 'b']), 1, 'D: bb -> 跳到 bb.txt')
  eq(type(s, names, 1, ['b']), 2, 'D: bbb -> 没有 bbb 开头则轮换')
}

// E. Raymond Chen 原文的例子（Llama）
{
  const names = ['Cougar', 'Leopard', 'Lemur', 'Lion', 'Llama', 'Tiger']
  const s = new IncrementalSearch()
  eq(type(s, names, -1, ['L']), 1, 'E: L -> Leopard')
  const s2 = new IncrementalSearch()
  eq(type(s2, names, -1, ['L', 'L']), 4, 'E: LL -> 优先 Ll 开头的 Llama（PREFER_EXACT_ON_REPEAT=true）')
  eq(type(s2, names, 4, ['A']), 4, 'E: LLA -> 停在 Llama')
  const s3 = new IncrementalSearch()
  let idx = type(s3, names, -1, ['L', 'L'])
  eq(idx, 4, 'E: 连按 L 的落点')
  // 纯 Win32 行为下第二步应该是 Lemur(2)，第三步再变 LLA 时跳到 Llama(4)
  eq(isRepeatedChar('ll') && isRepeatedChar('b') && !isRepeatedChar('bca'), true, 'E: isRepeatedChar')
}

// F. 超过超时后缓冲重置
{
  const names = ['bob.txt', 'car.txt', 'cat.txt']
  const s = new IncrementalSearch()
  s.push('b', 100)
  eq(s.find(names, -1), 0, 'F: b -> bob')
  s.push('c', 100 + 700)
  eq(s.text, 'c', 'F: 超时后缓冲重置')
  eq(s.find(names, 0), 1, 'F: c -> car（从当前项之后开始）')
}

// G. 没有匹配时返回 -1
{
  const s = new IncrementalSearch()
  const names = ['aaa.txt', 'bbb.txt']
  s.push('z', 100)
  eq(s.find(names, -1), -1, 'G: 无匹配返回 -1')
}

// H. 中文文件名（输入法提交的字符）
{
  const s = new IncrementalSearch()
  const names = ['图片.png', '文档.txt']
  s.push('文', 100)
  eq(s.find(names, -1), 1, 'H: 中文匹配')
  eq(isSearchChar('文'), true, 'H: 中文算可搜索字符')
}

// I. 边界
{
  const s = new IncrementalSearch()
  eq(s.find([], -1), -1, 'I: 空列表')
  s.push('a', 0)
  eq(s.find(['a.txt'], 0), 0, 'I: 单项列表')
  eq(isSearchChar(' '), false, 'I: 空格忽略')
  eq(isSearchChar('Enter'), false, 'I: 功能键忽略')
  eq(isSearchChar('-'), true, 'I: 符号可搜索')
  eq(isSearchChar('"'), true, 'I: Windows 不允许的字符也可搜索（放宽）')
  s.reset()
  eq(s.text, '', 'I: reset 清空')
  eq(s.find(['a.txt'], -1), -1, 'I: reset 后不匹配')
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
