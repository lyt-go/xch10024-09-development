import type { ActionContext, ActionOutcome, EntryRow, RowPatch } from '@/data/types'
import { BUNDLE_ITEM_MODULE, PHOTO_MODULE, photoCode, sourceLabel, text, usableIndexes } from './photo-source'
import { pickSource } from './bundleitem'

export const MODULE = 'bundle'
export const ENTITY = '行程汇编'
export const NAME = '行程汇编'
export const OPERATION_TERM = "确认汇编"
export const FIELDS = ["行程名称", "覆盖日期", "汇编人员", "登记编号", "班次", "照片条目", "照片项数", "签入索引清单", "签入时刻", "确认人", "撤销原因", "撤销时刻", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["行程名称", "覆盖日期", "汇编人员"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认汇编": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

function codesIn(value: string): string[] {
  return value
    .split(/[；;、,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/** 汇编照片条目：来自「照片条目」字段登记的条目，以及已挂上的明细行。 */
export function activeItems(rows: Record<string, EntryRow[]>, bundle: EntryRow): EntryRow[] {
  const code = text(bundle, '登记编号')
  return (rows[BUNDLE_ITEM_MODULE] ?? []).filter(
    (item) => text(item, '汇编登记编号') === code && String(item.status) !== '已移除',
  )
}

/** 汇总一组条目实际签入的来源，供交付记录逐条核对。 */
export function signedList(items: EntryRow[]): string {
  return items
    .map((item) => `${text(item, '照片编号') || '未归并照片'}=${text(item, '签入来源')}`)
    .join('；')
}

/** 登记了但还没有明细行的照片，提交确认时补成待签入条目。 */
function missingItemCreates(
  rows: Record<string, EntryRow[]>,
  bundle: EntryRow,
  photos: EntryRow[],
  items: EntryRow[],
): NonNullable<ActionOutcome['creates']> {
  const bundleCode = text(bundle, '登记编号')
  // 已移除或已存在的条目都算「处理过」，不再重复补，也不能绕开移除重新签入。
  const seen = new Set(
    (rows[BUNDLE_ITEM_MODULE] ?? [])
      .filter((item) => text(item, '汇编登记编号') === bundleCode)
      .map((item) => text(item, '照片索引')),
  )
  const wanted = codesIn(text(bundle, '照片条目'))
  return wanted
    .filter((code) => !seen.has(code))
    .map((code) => {
      const photo = photos.find((row) => photoCode(row) === code)
      return {
        module: BUNDLE_ITEM_MODULE,
        values: {
          '汇编登记编号': bundleCode,
          '照片索引': code,
          '照片编号': text(photo, '照片编号') || code,
          '签入状态': '待签入',
          '登记编号': `${bundleCode}-${code}`,
          status: '待签入',
          pending: true,
          abnormal: false,
        },
      }
    })
}

/**
 * 逐项签入：有可用来源的照片正常签入；没有可用来源的那一项只标成「缺少有效索引」，
 * 不拖累同一汇编里已经关联有效索引的照片，条目本身也不会从汇编里消失。
 */
function signInAll(
  rows: Record<string, EntryRow[]>,
  items: EntryRow[],
  now: string,
): { patches: RowPatch[]; signed: RowPatch[]; blocked: string[]; failures: string[] } {
  const photos = rows[PHOTO_MODULE] ?? []
  const patches: RowPatch[] = []
  const blocked: string[] = []
  const failures: string[] = []
  for (const item of items) {
    const picked = pickSource(photos, item)
    if (!picked.source) {
      blocked.push(text(item, '照片索引') || `条目#${item.id}`)
      failures.push(`${text(item, '照片索引') || `条目#${item.id}`}：${picked.reason}`)
      patches.push({
        module: BUNDLE_ITEM_MODULE,
        id: item.id,
        values: {
          status: '缺少有效索引',
          pending: true,
          abnormal: true,
          '签入状态': '缺少有效索引',
          '可用来源数': 0,
          '签入来源': '',
          '签入设备': '',
          '拍摄时刻': '',
          '撤销原因': picked.reason || '',
        },
      })
      continue
    }
    const source = picked.source
    patches.push({
      module: BUNDLE_ITEM_MODULE,
      id: item.id,
      values: {
        status: '已签入',
        pending: false,
        abnormal: false,
        '签入来源': photoCode(source),
        '签入设备': text(source, '来源设备'),
        '拍摄时刻': text(source, '拍摄时刻'),
        '签入时刻': now,
        '签入状态': '已签入',
        '照片编号': picked.group,
        '可用来源数': usableIndexes(photos, picked.group).length,
        '签入来源说明': sourceLabel(source),
      },
    })
  }
  const signed = patches.filter((patch) => patch.values['签入来源'] !== '')
  return { patches, signed, blocked, failures }
}

function checkSignable(rows: Record<string, EntryRow[]>, items: EntryRow[]): string[] {
  const photos = rows[PHOTO_MODULE] ?? []
  const failures: string[] = []
  for (const item of items) {
    const picked = pickSource(photos, item)
    if (!picked.source) failures.push(`${text(item, '照片索引') || `条目#${item.id}`}：${picked.reason}`)
  }
  return failures
}

export function runAction(context: ActionContext): ActionOutcome | undefined {
  const { action, row, values, rows, now } = context
  const photos = rows[PHOTO_MODULE] ?? []
  const items = activeItems(rows, row)

  if (action === '提交确认' || action === '确认汇编') {
    // 登记过「照片条目」但还没有明细行的照片，先补成待签入条目。
    const creates = missingItemCreates(rows, row, photos, items)
    const pendingItems: EntryRow[] = [
      ...items,
      ...creates.map((create, offset) => ({
        id: -(offset + 1),
        status: '待签入',
        pending: true,
        abnormal: false,
        ...Object.fromEntries(
          Object.entries(create.values).map(([key, value]) => [key, String(value)]),
        ),
      })),
    ]
    if (!pendingItems.length) {
      return { ok: false, message: '汇编还没有照片条目，登记照片后再提交确认' }
    }
    if (action === '提交确认') {
      // 提交阶段允许个别照片暂时缺来源：先记下待确认，确认时再逐项签入；
      // 只有一项都签不进来时才退回。
      return {
        ok: true,
        message: `已提交确认，${pendingItems.length} 项照片待确认${checkSignable(rows, pendingItems).length ? '（部分缺有效来源）' : ''}`,
        creates,
        patches: [{
          module: MODULE,
          id: row.id,
          values: {
            status: '待确认',
            pending: true,
            abnormal: false,
            '签入索引清单': '',
          },
        }],
      }
    }

    // 确认汇编时逐项签入（含刚补出的条目）：缺来源的那一项留在汇编里标成「缺少有效索引」，
    // 已关联有效索引的照片照常签入并随晚班资料发出。条目已实际选定的来源优先保留。
    const signIn = signInAll(rows, pendingItems, now)
    const confirmed = pendingItems
      .filter((item) => item.id > 0)
      .map((item) => {
        const patch = signIn.patches.find((candidate) => candidate.id === item.id)
        return patch && patch.values['签入来源'] !== ''
          ? `${text(item, '照片索引')}=${String(patch.values['签入来源'])}`
          : ''
      })
      .filter(Boolean)
    if (!signIn.signed.length) {
      return { ok: false, message: `汇编不能签入：${signIn.failures.join('；')}` }
    }
    const blockedNote = signIn.blocked.length ? `；${signIn.blocked.join('、')} 缺少有效索引，留待补来源` : ''
    return {
      ok: true,
      message: `已确认汇编，签入照片 ${signIn.signed.length} 项${blockedNote}`,
      creates,
      patches: [
        ...signIn.patches.filter((patch) => patch.id > 0),
        {
          module: MODULE,
          id: row.id,
          values: {
            status: '已确认',
            pending: false,
            abnormal: signIn.blocked.length > 0,
            '照片项数': pendingItems.length,
            '照片条目': text(row, '照片条目'),
            '签入索引清单': confirmed.join('；'),
            '签入时刻': now,
            '确认人': text(values as unknown as EntryRow, '确认人') || text(row, '汇编人员'),
          },
        },
      ],
    }
  }

  if (action === '撤回记录') {
    const reason = text(values as unknown as EntryRow, '撤销原因')
    if (!reason) return { ok: false, message: '请填写撤销原因' }
    return {
      ok: true,
      message: '已撤回汇编，原签入记录保留可回查',
      patches: [{
        module: MODULE,
        id: row.id,
        values: {
          status: '已撤回',
          pending: false,
          abnormal: true,
          '撤销原因': reason,
          '撤销时刻': now,
          '签入索引清单': text(row, '签入索引清单'),
        },
      }],
    }
  }
  return undefined
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
