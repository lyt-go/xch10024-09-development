import type { ActionContext, ActionOutcome, EntryRow } from '@/data/types'
import { photoCode, resolvePhoto, revocationPatches, text } from './photo-source'

export const MODULE = 'review'
export const ENTITY = '日志复核'
export const NAME = '日志复核'
export const OPERATION_TERM = "完成复核"
export const FIELDS = ["记录编号", "复核人员", "修订说明", "关联照片索引", "更正说明", "更正时刻", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["记录编号", "复核人员", "修订说明"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"完成复核": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 跨班更正：晚班复核员在日志复核列表页把「关联照片索引」指向重复挂错的那一条，
 * 完成复核时只撤回这一条索引。早班已确认汇编里的条目、设备和拍摄时刻保持原样，
 * 撤销原因同时写进复核记录和照片索引，之后两边都能各自回查。
 */
function correctSource(
  context: ActionContext,
  targetCode: string,
  reason: string,
  operator: string,
): ActionOutcome {
  const { row, rows, now } = context
  const photos = rows.photo ?? []
  const target = resolvePhoto(photos, targetCode)
  if (!target) return { ok: false, message: `没有找到照片索引 ${targetCode}` }
  const code = photoCode(target)
  if (String(target.status) === '已撤回') {
    return { ok: false, message: `照片索引 ${code} 已经撤回，无需重复更正` }
  }
  const effectiveReason = reason || text(row, '修订说明')
  if (!effectiveReason) return { ok: false, message: '更正来源需要填写更正说明或修订说明' }
  const outcome = revocationPatches(rows, code, effectiveReason, operator, text(row, '登记编号'), now)
  return {
    ok: true,
    message: `已完成复核更正，撤回来源 ${code}；同一照片的其他有效索引仍可签入`,
    patches: [
      {
        module: MODULE,
        id: row.id,
        values: {
          status: '已确认',
          pending: false,
          abnormal: true,
          '关联照片索引': code,
          '更正说明': effectiveReason,
          '更正时刻': now,
          '修订说明': effectiveReason,
        },
      },
      ...outcome.patches,
    ],
  }
}

export function runAction(context: ActionContext): ActionOutcome | undefined {
  const { action, row, values, now } = context
  if (action !== '完成复核') return undefined
  const input = values as unknown as EntryRow
  const targetCode = text(input, '关联照片索引')
  if (!targetCode) {
    return {
      ok: true,
      message: `${ENTITY}已完成复核`,
      patches: [{
        module: MODULE,
        id: row.id,
        values: {
          status: '已确认',
          pending: false,
          abnormal: false,
          '更正说明': text(input, '更正说明'),
          '更正时刻': now,
        },
      }],
    }
  }
  const reason = text(input, '更正说明') || text(row, '修订说明')
  return correctSource(context, targetCode, reason, text(row, '复核人员'))
}
