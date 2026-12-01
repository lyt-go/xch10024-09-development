import type { ActionContext, ActionOutcome, EntryRow } from '@/data/types'
import { revocationPatches, text } from './photo-source'

export const MODULE = 'photo'
export const ENTITY = '照片索引'
export const NAME = '照片索引'
export const OPERATION_TERM = "确认照片"
export const FIELDS = ["拍摄对象", "拍摄时刻", "来源设备", "来源类型", "照片编号", "登记编号", "复核人员", "复核时刻", "复核件编号", "撤销原因", "撤销时刻", "撤销人", "撤销复核", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["拍摄对象", "拍摄时刻", "来源设备"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认照片": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 照片索引自己的动作。
 * 「确认照片」把复核员、来源类型和确认时刻落回索引本身；「撤回记录」只撤回当前这一条，
 * 同一张照片的其他有效索引不受影响，已引用它的汇编条目转成待重新签入。
 */
export function runAction(context: ActionContext): ActionOutcome | undefined {
  const { action, row, values, rows, now } = context
  if (action === '确认照片') {
    const reviewer = text(values as unknown as EntryRow, '复核人员')
    if (!reviewer) return { ok: false, message: '请填写执行确认的复核员' }
    const sourceType = text(values as unknown as EntryRow, '来源类型')
    return {
      ok: true,
      message: `${ENTITY}已确认，可被汇编签入`,
      patches: [{
        module: MODULE,
        id: row.id,
        values: {
          status: '已确认',
          pending: false,
          abnormal: false,
          '复核人员': reviewer,
          '复核时刻': now,
          '来源类型': sourceType,
        },
      }],
    }
  }
  if (action === '撤回记录') {
    const reason = text(values as unknown as EntryRow, '撤销原因')
    if (!reason) return { ok: false, message: '请填写撤销原因' }
    const outcome = revocationPatches(rows, text(row, '登记编号'), reason, text(row, '复核人员') || text(row, '负责人'), '', now)
    if (!outcome.photo) return { ok: false, message: '没有找到这条照片索引' }
    return {
      ok: true,
      message: `已撤回来源 ${outcome.photo['登记编号'] || outcome.photo.id}，同一照片的其他有效索引仍可签入`,
      patches: outcome.patches,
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
