import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type {
  ActionContext,
  ActionOutcome,
  ActionResult,
  EntryRow,
  ModuleMeta,
  OverviewResult,
  PageResult,
  RowPatch,
} from '@/data/types'
import { domainFor } from '@/domain'
import { sortItems } from '@/domain/bundleitem'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

type DomainRunner = {
  runAction?: (context: ActionContext) => ActionOutcome | undefined
}

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

/** 主记录下挂的明细，例如某个行程汇编里的照片条目。 */
export function listRelated(
  key: string,
  parentId: number,
  relationIndex = 0,
  filters: Record<string, string> = {},
): PageResult {
  const meta = moduleMeta(key)
  const relation = meta.related?.[relationIndex]
  if (!relation) return { items: [], total: 0, page: 1, size: 0 }
  const parent = listRows(key).find((row) => Number(row.id) === parentId)
  if (!parent) return { items: [], total: 0, page: 1, size: 0 }
  const link = String(parent[relation.parentField] ?? '')
  const items = filterRows(listRows(relation.module), filters).filter(
    (row) => String(row[relation.childField] ?? '') === link,
  )
  return { items: sortItems(items), total: items.length, page: 1, size: items.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

function applyPatches(patches: RowPatch[]): void {
  if (!patches.length) return
  const store = allRows()
  const touched = new Map<string, EntryRow[]>()
  const changed = new Set<string>()
  for (const patch of patches) {
    const rows = [...(touched.get(patch.module) ?? store[patch.module] ?? [])]
    const index = rows.findIndex((row) => Number(row.id) === patch.id)
    if (index < 0) continue
    rows[index] = {
      ...rows[index],
      ...patch.values,
      status: patch.values.status !== undefined ? String(patch.values.status) : rows[index].status,
      pending:
        patch.values.pending !== undefined ? Boolean(patch.values.pending) : rows[index].pending,
      abnormal:
        patch.values.abnormal !== undefined ? Boolean(patch.values.abnormal) : rows[index].abnormal,
    }
    touched.set(patch.module, rows)
    changed.add(patch.module)
  }
  for (const module of changed) {
    saveRows(module, touched.get(module) as EntryRow[])
  }
}

function applyCreates(creates: ActionOutcome['creates']): void {
  if (!creates?.length) return
  const touched = new Map<string, EntryRow[]>()
  for (const create of creates) {
    const meta = moduleMeta(create.module)
    const rows = [...(touched.get(create.module) ?? listRows(create.module))]
    const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
    const entry: EntryRow = {
      id,
      ...Object.fromEntries(meta.fields.map((field) => [field, create.values[field] ?? ''])),
      status: String(create.values.status ?? meta.statuses[0]),
      pending: Boolean(create.values.pending ?? true),
      abnormal: Boolean(create.values.abnormal ?? false),
    }
    touched.set(create.module, [...rows, entry])
  }
  for (const [module, rows] of touched) saveRows(module, rows)
}

export function runAction(
  key: string,
  id: number,
  action: string,
  values: Record<string, string> = {},
  timestamp = new Date().toISOString(),
): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }

  // 模块自己的动作（含来源撤销、汇编签入、交付核对）先走领域规则，返回补丁后统一落盘。
  const domain = domainFor(key) as DomainRunner
  if (typeof domain.runAction === 'function') {
    const outcome = domain.runAction({
      action,
      row: rows[index],
      values,
      rows: allRows(),
      now: timestamp,
    })
    if (outcome) {
      if (!outcome.ok) return { ok: false, message: outcome.message }
      applyPatches(outcome.patches ?? [])
      applyCreates(outcome.creates)
      return { ok: true, message: outcome.message }
    }
  }

  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `﻿${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()]
    .filter((meta) => !meta.hidden)
    .map((meta) => {
      const entries = rows[meta.key] ?? []
      return {
        name: meta.name,
        created: entries.length,
        pending: entries.filter((row) => row.pending).length,
        abnormal: entries.filter((row) => row.abnormal).length,
      }
    })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
