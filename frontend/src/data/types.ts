/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

/** 下拉选项：value 用于落盘，label 供现场核对。 */
export type ActionOption = {
  value: string
  label: string
}

/** 动作需要现场补充的输入项；没有输入项的动作点击后直接执行。 */
export type ActionInput = {
  field: string
  placeholder?: string
  required?: boolean
  options?: ActionOption[]
  help?: string
}

/** 主模块下方关联的明细模块，例如行程汇编下的照片条目。 */
export type ModuleRelation = {
  module: string
  title: string
  note?: string
  parentField: string
  childField: string
  fields?: string[]
  createFields?: string[]
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
  filterFields?: string[]
  actionForms?: Record<string, ActionInput[]>
  related?: ModuleRelation[]
  /** 明细模块只挂在主模块下方，不在侧栏和概览里单列。 */
  hidden?: boolean
}

/** 动作执行时由领域层读取的全量记录，不直接修改，只返回补丁。 */
export type ActionContext = {
  action: string
  row: EntryRow
  values: Record<string, string>
  rows: Record<string, EntryRow[]>
  now: string
}

export type RowPatch = {
  module: string
  id: number
  values: Record<string, string | number | boolean>
}

/** 领域动作的结果；patches 里的字段会在本地服务层统一落盘。 */
export type ActionOutcome = {
  ok: boolean
  message: string
  patches?: RowPatch[]
  creates?: { module: string; values: Record<string, string | number | boolean> }[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
