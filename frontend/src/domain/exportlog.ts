import type { ActionContext, ActionOutcome, EntryRow } from '@/data/types'
import {
  BUNDLE_ITEM_MODULE,
  PHOTO_MODULE,
  SOURCE_PATROL,
  SOURCE_REVIEW_COPY,
  findPhoto,
  isSourceUsable,
  photoGroup,
  resolvePhoto,
  text,
} from './photo-source'

export const MODULE = 'exportlog'
export const ENTITY = '交付记录'
export const NAME = '交付记录'
export const OPERATION_TERM = "确认交付"
export const FIELDS = ["导出范围", "接收人员", "交付时刻", "关联汇编", "核对照片索引", "核对方式", "核对设备", "签收编号", "核对结果", "核对时刻", "交接说明", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["导出范围", "接收人员", "交付时刻"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认交付": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 交付核对：接收员只能凭汇编实际签入的那条来源完成照片核对。
 * 同一张照片的其他有效索引不能拿来顶替当前交付的这条。
 */
export function runAction(context: ActionContext): ActionOutcome | undefined {
  const { action, row, values, rows, now } = context
  if (action !== '确认交付') return undefined
  const input = values as unknown as EntryRow
  const bundleCode = text(input, '关联汇编')
  const checkedCode = text(input, '核对照片索引')
  const method = text(input, '核对方式')
  if (!bundleCode || !checkedCode) {
    return { ok: false, message: '请填写关联汇编与本次核对的照片索引' }
  }
  const bundle = (rows.bundle ?? []).find((item) => text(item, '登记编号') === bundleCode)
  if (!bundle) return { ok: false, message: `没有找到汇编 ${bundleCode}` }
  if (String(bundle.status) !== '已确认') {
    return { ok: false, message: `汇编 ${bundleCode} 当前「${bundle.status}」，需先确认汇编` }
  }

  const photos = rows[PHOTO_MODULE] ?? []
  const checked = resolvePhoto(photos, checkedCode)
  const checkedGroup = checked ? photoGroup(checked) : ''
  const items = (rows[BUNDLE_ITEM_MODULE] ?? []).filter(
    (item) =>
      text(item, '汇编登记编号') === bundleCode &&
      String(item.status) !== '已移除' &&
      (text(item, '照片索引') === checkedCode ||
        (checkedGroup !== '' && text(item, '照片编号') === checkedGroup)),
  )
  if (!items.length) {
    return { ok: false, message: `照片 ${checkedCode} 不在汇编 ${bundleCode} 的签入清单里` }
  }
  const signed = items.find((item) => ['已签入', '已采用'].includes(String(item.status)))
  if (!signed) {
    return { ok: false, message: `照片 ${checkedCode} 在汇编中尚未签入，无法核对` }
  }
  const signedCode = text(signed, '签入来源')
  if (signedCode !== checkedCode) {
    return {
      ok: false,
      message: `汇编实际签入的是 ${signedCode}，不能拿另一份索引 ${checkedCode} 完成当前交付的这项核对`,
    }
  }
  const source = findPhoto(photos, signedCode)
  if (!source || !isSourceUsable(source)) {
    return { ok: false, message: `签入来源 ${signedCode} 已撤回，不能用于本次交付核对` }
  }

  const sourceType = text(source, '来源类型')
  if (method === SOURCE_PATROL) {
    const device = text(input, '核对设备')
    if (!device) return { ok: false, message: '签入的是巡查机来源，请验原机并记录设备' }
    if (text(source, '来源设备') !== device) {
      return { ok: false, message: `原机设备 ${device} 与签入来源设备 ${text(source, '来源设备')} 不一致` }
    }
  } else if (method === SOURCE_REVIEW_COPY) {
    const receipt = text(input, '签收编号')
    if (!receipt) return { ok: false, message: '签入的是复核件来源，请核对随单件并记录签收编号' }
  } else {
    return { ok: false, message: '请选择核对方式：巡查机或复核件' }
  }
  if (sourceType && sourceType !== method) {
    return {
      ok: false,
      message: `签入来源是${sourceType}，本次核对方式为${method}，请按签入来源核对`,
    }
  }

  const result = `${method}·${signedCode}·${method === SOURCE_PATROL ? `设备 ${text(input, '核对设备')}` : `签收 ${text(input, '签收编号')}`}`
  return {
    ok: true,
    message: `已确认交付，照片核对：${result}`,
    patches: [{
      module: MODULE,
      id: row.id,
      values: {
        status: '已确认',
        pending: false,
        abnormal: false,
        '关联汇编': bundleCode,
        '核对照片索引': signedCode,
        '核对方式': method,
        '核对设备': text(input, '核对设备'),
        '签收编号': text(input, '签收编号'),
        '核对结果': result,
        '核对时刻': now,
      },
    }],
  }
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
