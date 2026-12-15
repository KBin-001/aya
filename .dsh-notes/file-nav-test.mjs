import {
  deselect,
  getInternals,
  getItems,
  getSelectedIndex,
  pageStep,
  selectIndex,
} from '../src/renderer/main/components/file/lib/fileNav'

let failed = 0
function eq(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) {
    failed++
    console.log(
      `FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`
    )
  } else {
    console.log(`ok   ${label} = ${JSON.stringify(actual)}`)
  }
}

function makeNode(name) {
  const node = { data: { file: { name } }, container: null }
  return node
}

function makeGrid(count, clientHeight = 100) {
  const displayNodes = []
  for (let i = 0; i < count; i++) {
    displayNodes.push(makeNode(`file-${String(i).padStart(3, '0')}.txt`))
  }
  const calls = { focus: null, render: 0 }
  return {
    displayNodes,
    selectedNode: null,
    dataContainer: { scrollTop: 0, clientHeight },
    container: {
      focus(opts) {
        calls.focus = opts
      },
    },
    selectNode(node) {
      this.selectedNode = node
    },
    renderData() {
      calls.render++
    },
    calls,
  }
}

function makeIconList(perRow = 4, rows = 3, itemH = 50, viewH = 120) {
  const displayIcons = []
  const container = {
    scrollTop: 0,
    clientHeight: viewH,
    // 视口的位置固定，内容随 scrollTop 上移（和真实 DOM 一致）
    getBoundingClientRect: () => ({ top: 0, bottom: viewH }),
  }
  for (let i = 0; i < perRow * rows; i++) {
    const contentTop = Math.floor(i / perRow) * itemH
    displayIcons.push({
      data: { file: { name: `icon-${i}.png` } },
      container: {
        getBoundingClientRect: () => {
          const top = contentTop - container.scrollTop
          return { top, bottom: top + itemH }
        },
      },
    })
  }
  return {
    displayIcons,
    selectedIcon: null,
    container,
    selectIcon(icon) {
      this.selectedIcon = icon
    },
  }
}

// 1. 取内部结构
{
  eq(getInternals(null), null, '1: null 实例')
  eq(getInternals({}), null, '1: 缺字段的实例')
  const grid = makeGrid(3)
  const internals = getInternals({ dataGrid: grid, iconList: makeIconList() })
  eq(!!internals, true, '1: 正常实例')
}

// 2. 列表视图：取显示项 / 选中下标
{
  const grid = makeGrid(25)
  const internals = { dataGrid: grid, iconList: makeIconList() }
  eq(getItems(internals, true).length, 25, '2: 显示项数量')
  eq(getItems(internals, true)[7].name, 'file-007.txt', '2: 显示顺序')
  eq(getSelectedIndex(internals, true), -1, '2: 未选中返回 -1')

  selectIndex(internals, true, 7)
  eq(grid.selectedNode, grid.displayNodes[7], '2: 选中的节点')
  eq(getSelectedIndex(internals, true), 7, '2: 选中下标')
  eq(grid.calls.focus, { preventScroll: true }, '2: 列表拿到焦点（蓝色高亮）')
  eq(grid.dataContainer.scrollTop, 60, '2: 第 7 行在屏幕外，滚到刚好露出')
  eq(grid.calls.render > 0, true, '2: 触发了行渲染')
}

// 3. 列表视图：最小滚动（向下 / 向上）
{
  const grid = makeGrid(25, 100) // 一屏 5 行
  const internals = { dataGrid: grid, iconList: makeIconList() }

  selectIndex(internals, true, 10)
  eq(grid.dataContainer.scrollTop, 120, '3: 向下滚到刚好可见')
  eq(getSelectedIndex(internals, true), 10, '3: 下标仍正确')

  selectIndex(internals, true, 3)
  eq(grid.dataContainer.scrollTop, 60, '3: 向上滚到刚好可见')

  selectIndex(internals, true, 24)
  eq(grid.dataContainer.scrollTop, 400, '3: 最后一项滚到底')
}

// 4. 列表视图：翻页步长
{
  const grid = makeGrid(25, 100)
  eq(pageStep({ dataGrid: grid, iconList: makeIconList() }, true), 5, '4: 翻页步长')
}

// 5. 图标视图：选中 / 最小滚动 / 翻页步长
{
  const iconList = makeIconList(4, 3, 50) // 12 个，每行 4 个，行高 50，可视高 120
  const internals = { dataGrid: makeGrid(0), iconList }
  eq(getItems(internals, false).length, 12, '5: 图标项数量')
  eq(pageStep(internals, false), 12, '5: 翻页步长=可见项数（第三行露出一半也算）')

  // 视口刚好到第二行底部：第三行不算可见
  const exact = makeIconList(4, 3, 50, 100)
  eq(
    pageStep({ dataGrid: makeGrid(0), iconList: exact }, false),
    8,
    '5: 视口 100px 时只算前两行 8 个'
  )

  selectIndex(internals, false, 1)
  eq(iconList.selectedIcon, iconList.displayIcons[1], '5: 选中图标')
  eq(iconList.container.scrollTop, 0, '5: 第一行可见，不滚动')
  eq(getSelectedIndex(internals, false), 1, '5: 图标选中下标')

  selectIndex(internals, false, 9) // 第三行（内容位置 100~150），视口 0~120
  eq(iconList.container.scrollTop, 30, '5: 向下滚到刚好可见')

  selectIndex(internals, false, 0)
  eq(iconList.container.scrollTop, 0, '5: 回到第一行后滚回顶部')
}

// 6. 取消选择
{
  const grid = makeGrid(3)
  const iconList = makeIconList(2, 1)
  const internals = { dataGrid: grid, iconList }
  selectIndex(internals, true, 1)
  selectIndex(internals, false, 1)
  deselect(internals, true)
  eq(grid.selectedNode, null, '6: 列表取消选择')
  deselect(internals, false)
  eq(iconList.selectedIcon, null, '6: 图标取消选择')
}

// 7. 越界不炸
{
  const grid = makeGrid(3)
  const internals = { dataGrid: grid, iconList: makeIconList(2, 1) }
  selectIndex(internals, true, 99)
  eq(grid.selectedNode, null, '7: 越界下标不选中')
  selectIndex(internals, false, -1)
  eq(internals.iconList.selectedIcon, null, '7: 负数下标不选中')
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
