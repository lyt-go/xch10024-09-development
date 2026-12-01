import type { EntryRow, RowPatch } from '@/data/types'

/**
 * 照片索引的来源规则。
 *
 * 同一张现场照片可能由多台设备各留一条索引：照片编号相同即视为同一张照片；
 * 未填写照片编号的旧数据退回用「拍摄对象 + 拍摄时刻」归并。
 * 只有复核员确认过（已确认）且未被撤回的索引才可以被汇编签入和交付核对。
 */

export const PHOTO_MODULE = 'photo'
export const BUNDLE_ITEM_MODULE = 'bundleitem'
export const SOURCE_PATROL = '巡查机'
export const SOURCE_REVIEW_COPY = '复核件'
export const STATUS_CONFIRMED = '已确认'
export const STATUS_REVOKED = '已撤回'

export function text(row: Record<string, unknown> | undefined, field: string): string {
  return String(row?.[field] ?? '').trim()
}

export function photoCode(row: EntryRow): string {
  return text(row, '登记编号') || text(row, '照片编号') || `照片索引#${row.id}`
}

export function photoGroup(row: EntryRow): string {
  const explicit = text(row, '照片编号')
  if (explicit) return explicit
  const object = text(row, '拍摄对象')
  const taken = text(row, '拍摄时刻')
  if (object || taken) return `${object}|${taken}`
  return photoCode(row)
}

export function findPhoto(photos: EntryRow[], code: string): EntryRow | undefined {
  return photos.find((row) => photoCode(row) === code)
}

/** 按登记编号或行号找索引，界面上的「照片索引」下拉用的是登记编号。 */
export function resolvePhoto(photos: EntryRow[], value: string): EntryRow | undefined {
  return (
    findPhoto(photos, value) ||
    photos.find((row) => String(row.id) === value) ||
    photos.find((row) => sourceLabel(row) === value)
  )
}

export function isSourceRevoked(row: EntryRow): boolean {
  return String(row.status) === STATUS_REVOKED
}

export function isSourceUsable(row: EntryRow): boolean {
  return String(row.status) === STATUS_CONFIRMED && !isSourceRevoked(row)
}

export function usableIndexes(photos: EntryRow[], group: string): EntryRow[] {
  return photos.filter((row) => photoGroup(row) === group && isSourceUsable(row))
}

export function indexesOfGroup(photos: EntryRow[], group: string): EntryRow[] {
  return photos.filter((row) => photoGroup(row) === group)
}

export function sourceLabel(row: EntryRow): string {
  const type = text(row, '来源类型')
  const device = text(row, '来源设备') || '来源设备未填'
  const taken = text(row, '拍摄时刻')
  return `${photoCode(row)}（${type ? `${type}·` : ''}${device}${taken ? `·${taken}` : ''}）`
}

export function revokeReason(row: EntryRow): string {
  return text(row, '撤销原因')
}

/**
 * 撤回一条照片索引，并把影响带到已经引用它的汇编条目和行程汇编。
 *
 * 条目不会被删除：同一张照片还有有效索引时变成「待重新签入」，一条有效索引都不剩时
 * 变成「缺少有效索引」。已确认的早班汇编保持已确认状态，只标异常，方便回查撤销原因。
 */
export function revocationPatches(
  all: Record<string, EntryRow[]>,
  code: string,
  reason: string,
  operator: string,
  reviewRef: string,
  now: string,
): { patches: RowPatch[]; photo?: EntryRow } {
  const photos = all[PHOTO_MODULE] ?? []
  const photo = findPhoto(photos, code)
  if (!photo) return { patches: [] }

  const group = photoGroup(photo)
  const remaining = usableIndexes(photos, group).filter((row) => photoCode(row) !== code).length
  const patches: RowPatch[] = [
    {
      module: PHOTO_MODULE,
      id: photo.id,
      values: {
        status: STATUS_REVOKED,
        pending: false,
        abnormal: true,
        '撤销原因': reason,
        '撤销时刻': now,
        '撤销人': operator,
        '撤销复核': reviewRef,
        // 被撤回的来源不再占用签入口径，其他有效索引才能接手。
        '可用来源数': remaining,
      },
    },
  ]

  const affectedBundles = new Set<string>()
  for (const item of all[BUNDLE_ITEM_MODULE] ?? []) {
    const sameGroup =
      text(item, '照片编号') === group ||
      (() => {
        const linked = findPhoto(photos, text(item, '照片索引'))
        return linked ? photoGroup(linked) === group : false
      })()
    if (!sameGroup) continue
    affectedBundles.add(text(item, '汇编登记编号'))
    if (text(item, '照片索引') !== code || String(item.status) === '已移除') {
      // 同组其他条目不因这次撤销失效，只把剩余可用来源数刷新过来。
      patches.push({
        module: BUNDLE_ITEM_MODULE,
        id: item.id,
        values: { '可用来源数': remaining },
      })
      continue
    }
    const wasSignedIn = String(item.status) !== '待签入'
    let nextStatus = String(item.status)
    if (wasSignedIn) {
      nextStatus = remaining > 0 ? '待重新签入' : '缺少有效索引'
    }
    patches.push({
      module: BUNDLE_ITEM_MODULE,
      id: item.id,
      values: {
        status: nextStatus,
        pending: nextStatus !== '已采用',
        abnormal: true,
        '签入状态': nextStatus,
        '撤销原因': reason,
        '可用来源数': remaining,
      },
    })
  }

  for (const bundleCode of affectedBundles) {
    const bundle = (all.bundle ?? []).find((row) => text(row, '登记编号') === bundleCode)
    if (!bundle) continue
    // 汇编保持原状态，只把这次撤销连同原因记上供回查；草稿中的条目状态已按剩余来源更新。
    patches.push({
      module: 'bundle',
      id: bundle.id,
      values: {
        abnormal: true,
        '撤销说明': `${reason}（${now}）`,
      },
    })
  }

  return { patches, photo }
}
