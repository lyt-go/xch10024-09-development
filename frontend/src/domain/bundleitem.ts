import type { ActionContext, ActionOutcome, EntryRow, RowPatch } from '@/data/types'
import {
  BUNDLE_ITEM_MODULE,
  PHOTO_MODULE,
  isSourceUsable,
  photoCode,
  photoGroup,
  resolvePhoto,
  sourceLabel,
  text,
  usableIndexes,
} from './photo-source'

export const MODULE = BUNDLE_ITEM_MODULE
export const ENTITY = '汇编照片条目'
export const NAME = '汇编照片条目'
export const FIELDS = ["汇编登记编号", "照片索引", "照片编号", "签入状态", "可用来源数", "签入来源", "签入设备", "拍摄时刻", "签入时刻", "签入人", "撤销原因"]
export const REQUIRED_FIELDS = ["汇编登记编号", "照片索引"]
export const STATUS_ORDER = ["待签入", "已签入", "已采用", "待重新签入", "缺少有效索引", "来源已撤回", "已移除"]
export const ACTION_RULES: Record<string, string> = {
  "签入来源": "已签入",
  "撤回签入": "待签入",
  "移除条目": "已移除",
}

const DISPLAY_PRIORITY: Record<string, number> = {
  已采用: 0,
  已签入: 1,
  待重新签入: 2,
  缺少有效索引: 3,
  来源已撤回: 4,
  待签入: 5,
  已移除: 6,
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 为一个汇编条目挑一条当前可签入的索引。
 *
 * 先尊重汇编员已经实际选定的来源；没有选定或已失效时，再看条目原本登记的索引；
 * 都不行才在同一张照片的其他有效索引里挑一条。绝不退回到已撤回的来源，
 * 也不跨照片借用索引。
 */
export function pickSource(
  photos: EntryRow[],
  item: EntryRow,
): { source?: EntryRow; group: string; reason?: string } {
  const original = resolvePhoto(photos, text(item, '照片索引'))
  const group = original ? photoGroup(original) : text(item, '照片编号')
  const preferred = resolvePhoto(photos, text(item, '签入来源'))
  if (preferred && photoGroup(preferred) === group && isSourceUsable(preferred)) {
    return { source: preferred, group }
  }
  if (original && isSourceUsable(original)) {
    return { source: original, group }
  }
  const usable = usableIndexes(photos, group).sort((a, b) => Number(a.id) - Number(b.id))
  if (usable.length) return { source: usable[0], group }
  return { group, reason: '这张照片没有复核员确认且未撤回的来源，汇编不能签入' }
}

export function runAction(context: ActionContext): ActionOutcome | undefined {
  const { action, row, values, rows, now } = context
  const photos = rows[PHOTO_MODULE] ?? []
  if (action === '签入来源' || action === '确认汇编') {
    const requested = text(values as unknown as EntryRow, '签入来源')
    let chosen: EntryRow | undefined
    if (requested) {
      const candidate = resolvePhoto(photos, requested)
      const original = resolvePhoto(photos, text(row, '照片索引'))
      const group = original ? photoGroup(original) : text(row, '照片编号')
      if (!candidate || photoGroup(candidate) !== group) {
        return { ok: false, message: `来源 ${requested} 不属于这张照片，不能拿另一份索引签入` }
      }
      if (!isSourceUsable(candidate)) {
        return { ok: false, message: `来源 ${requested} 已撤回，晚班不能再签入` }
      }
      chosen = candidate
    }
    const picked = chosen ? { source: chosen, group: photoGroup(chosen) } : pickSource(photos, row)
    if (!picked.source) return { ok: false, message: picked.reason || '没有可签入的来源' }
    const source = picked.source
    const patches: RowPatch[] = [{
      module: MODULE,
      id: row.id,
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
    }]
    return {
      ok: true,
      message: `已签入来源 ${sourceLabel(source)}`,
      patches,
    }
  }
  if (action === '撤回签入') {
    return {
      ok: true,
      message: '已撤回签入，可改用同一照片的其他有效来源',
      patches: [{
        module: MODULE,
        id: row.id,
        values: { status: '待签入', pending: true, abnormal: false, '签入状态': '待签入' },
      }],
    }
  }
  if (action === '移除条目') {
    return {
      ok: true,
      message: '已从汇编移除该条目',
      patches: [{
        module: MODULE,
        id: row.id,
        values: { status: '已移除', pending: false, abnormal: false, '签入状态': '已移除' },
      }],
    }
  }
  return undefined
}

/** 条目先按状态归组，再按登记顺序排列，签入成功的排在前面。 */
export function sortItems(items: EntryRow[]): EntryRow[] {
  return [...items].sort((a, b) => {
    const rank = (DISPLAY_PRIORITY[String(a.status)] ?? 9) - (DISPLAY_PRIORITY[String(b.status)] ?? 9)
    return rank !== 0 ? rank : Number(a.id) - Number(b.id)
  })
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
