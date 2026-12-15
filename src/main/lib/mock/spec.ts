export interface MockDeviceSpec {
  serial: string
  name: string
  manufacturer: string
  model: string
  platform: 'mtk' | 'unisoc'
  board: string
  androidVersion: string
  sdk: string
  kernel: string
  props: Record<string, string>
}

function baseProps(spec: Omit<MockDeviceSpec, 'props'>): Record<string, string> {
  return {
    'ro.serialno': spec.serial,
    'ro.product.manufacturer': spec.manufacturer,
    'ro.product.model': spec.model,
    'ro.product.brand': 'AYA',
    'ro.product.name': 'aya_mock',
    'ro.product.device': 'aya_mock',
    'ro.product.marketname': spec.name,
    'ro.product.board': spec.board,
    'ro.board.platform': spec.board,
    'ro.hardware': spec.board,
    'ro.product.cpu.abi': 'arm64-v8a',
    'ro.build.version.release': spec.androidVersion,
    'ro.build.version.sdk': spec.sdk,
    'ro.build.fingerprint': `AYA/aya_mock/aya_mock:${spec.androidVersion}/MOCK/0001:userdebug/test-keys`,
    'ro.build.type': 'userdebug',
    'ro.debuggable': '1',
    'ro.aya.mock': '1',
  }
}

function make(spec: Omit<MockDeviceSpec, 'props'>): MockDeviceSpec {
  return { ...spec, props: baseProps(spec) }
}

export const MOCK_SPECS: MockDeviceSpec[] = [
  make({
    serial: 'MOCK-0001',
    name: '模拟设备 A',
    manufacturer: 'AYA-MOCK',
    model: 'Mock MTK A',
    platform: 'mtk',
    board: 'mt6985',
    androidVersion: '14',
    sdk: '34',
    kernel: '5.15.0-mock-aya-a',
  }),
  make({
    serial: 'MOCK-0002',
    name: '模拟设备 B',
    manufacturer: 'AYA-MOCK',
    model: 'Mock Unisoc B',
    platform: 'unisoc',
    board: 'ums9620',
    androidVersion: '13',
    sdk: '33',
    kernel: '5.4.0-mock-aya-b',
  }),
]
