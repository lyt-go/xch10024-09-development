<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
          <th v-if="meta.related?.length">照片条目</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
          <td v-if="meta.related?.length" class="row-actions">
            <button
              class="link"
              type="button"
              :data-testid="`related-${row.id}`"
              @click="openRelated(row)"
            >
              查看照片条目
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + (meta.related?.length ? 3 : 2)" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ relatedRelation ? relatedTitle : meta.entity }}</h3>
        <label v-for="field in visibleCreateFields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <select
            v-if="field === '照片索引'"
            v-model="createValues[field]"
            :data-testid="`create-${field}`"
            required
          >
            <option value="">请选择照片索引</option>
            <option v-for="option in optionsFor(field)" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
          <input
            v-else
            v-model="createValues[field]"
            :data-testid="`create-${field}`"
            :list="optionsFor(field).length ? `options-${field}` : undefined"
          />
          <datalist v-if="optionsFor(field).length" :id="`options-${field}`">
            <option v-for="option in optionsFor(field)" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </datalist>
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="pendingAction" class="modal-backdrop" data-testid="action-modal">
      <form class="modal" @submit.prevent="submitAction">
        <h3>{{ pendingAction.action }} · {{ meta.entity }}</h3>
        <p class="modal-note">{{ actionSummary }}</p>
        <label v-for="input in pendingAction.inputs" :key="input.field" class="create-field">
          <span>{{ input.field }}<em v-if="input.required" class="required-mark">*</em></span>
          <select
            v-if="input.options"
            v-model="actionValues[input.field]"
            :data-testid="`action-input-${input.field}`"
            :required="input.required"
          >
            <option value="">请选择{{ input.field }}</option>
            <option v-for="option in input.options" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
          <input
            v-else
            v-model="actionValues[input.field]"
            :data-testid="`action-input-${input.field}`"
            :placeholder="input.placeholder"
            :required="input.required"
          />
          <small v-if="input.help" class="field-help">{{ input.help }}</small>
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="pendingAction = null">取消</button>
          <button class="btn primary" data-testid="submit-action" type="submit" :disabled="acting">
            {{ acting ? '提交中…' : '确认' + pendingAction.action }}
          </button>
        </div>
      </form>
    </div>

    <section v-if="relatedBundle" class="related-panel" data-testid="related-panel">
      <header class="related-head">
        <div>
          <h3>{{ relatedTitle }} · {{ relatedBundle['登记编号'] }}</h3>
          <p class="page-desc">{{ relatedNote }}</p>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" :data-testid="`related-sign-${relatedBundle.id}`" @click="signAll(relatedBundle)">
            按有效来源全部签入
          </button>
          <button class="btn ghost" type="button" @click="relatedBundle = null">收起</button>
        </div>
      </header>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th v-for="column in relatedFields" :key="column">{{ column }}</th>
            <th>当前状态</th>
            <th>可执行动作</th>
          </tr>
        </thead>        <tbody>
          <tr
            v-for="item in relatedRows"
            :key="String(item.id)"
            :data-testid="`related-row-${item.id}`"
            :data-status="String(item.status)"
          >
            <td v-for="column in relatedFields" :key="column">{{ item[column] ?? '—' }}</td>
            <td>{{ item.status }}</td>
            <td class="row-actions">
              <button
                v-for="action in relatedActions"
                :key="action"
                class="link"
                type="button"
                :data-testid="`related-action-${item.id}-${action}`"
                @click="runRelatedAction(action, item)"
              >
                {{ action }}
              </button>
            </td>
          </tr>
          <tr v-if="!relatedRows.length">
            <td :colspan="relatedFields.length + 2" class="empty-state">
              这个汇编还没有照片条目，可在「照片条目」里登记照片索引后提交确认
            </td>
          </tr>
        </tbody>
      </table></div>
    </section>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="actionMessage" class="success-text" data-testid="action-message">{{ actionMessage }}</span>
      <span v-if="errorMessage" class="error-text" data-testid="error-message">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  listRelated,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { ActionInput, ActionOption, EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.filterFields ?? meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const pendingAction = ref<{ action: string; row: EntryRow; inputs: ActionInput[]; module?: string } | null>(null)
const actionValues = ref<Record<string, string>>({})
const acting = ref(false)
const actionMessage = ref('')
const relatedBundle = ref<EntryRow | null>(null)
const relatedRows = ref<EntryRow[]>([])
const relatedRelation = computed(() => meta.related?.[0])
const relatedTitle = computed(() => relatedRelation.value?.title ?? '关联条目')
const visibleCreateFields = computed(() => {
  const relation = relatedRelation.value
  if (!relation) return meta.fields
  const childMeta = moduleMeta(relation.module)
  const fields = relation.createFields?.length ? relation.createFields : childMeta.fields.slice(0, 3)
  return fields.filter((field) => field !== relation.childField && childMeta.fields.includes(field))
})
const relatedNote = computed(() => relatedRelation.value?.note ?? '')
const relatedFields = computed(() => {
  const relation = relatedRelation.value
  if (!relation) return []
  return relation.fields ?? moduleMeta(relation.module).fields.slice(0, 6)
})
const relatedActions = computed(() => {
  const relation = relatedRelation.value
  return relation ? moduleMeta(relation.module).actions : []
})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
const actionSummary = computed(() => {
  const pending = pendingAction.value
  if (!pending) return ''
  const fields = (pending.module ? moduleMeta(pending.module) : meta).fields.slice(0, 3)
  return fields.map((field) => `${field}：${pending.row[field] ?? '—'}`).join(' · ')
})

function referenceOptions(field: string): ActionOption[] {
  if (field === '关联照片索引' || field === '核对照片索引') {
    return listEntries('photo').items.map((row) => ({
      value: String(row['登记编号'] ?? row.id),
      label: `${row['登记编号'] ?? row.id}（${row.status}·${row['来源类型'] || '来源未填'}·${row['来源设备'] ?? ''}）`,
    }))
  }
  if (field === '关联汇编') {
    return listEntries('bundle').items.map((row) => ({
      value: String(row['登记编号'] ?? row.id),
      label: `${row['登记编号'] ?? row.id}（${row.status}·${row['行程名称'] ?? ''}）`,
    }))
  }
  if (field === '照片索引') {
    return listEntries('photo').items.map((row) => ({
      value: String(row['登记编号'] ?? row.id),
      label: `${row['登记编号'] ?? row.id}（${row.status}·${row['来源类型'] || '来源未填'}·${row['来源设备'] ?? ''}）`,
    }))
  }
  return []
}

function optionsFor(field: string): ActionOption[] {
  return referenceOptions(field)
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(
    visibleCreateFields.value.map((field) => {
      const relation = relatedRelation.value
      const parentValue =
        relation && field === relation.childField && relatedBundle.value
          ? String(relatedBundle.value[relation.parentField] ?? '')
          : ''
      return [field, parentValue]
    }),
  )
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const relation = relatedRelation.value
    const key = relation ? relation.module : meta.key
    if (relation) createValues.value[relation.childField] = String(relatedBundle.value?.[relation.parentField] ?? '')
    if (relation && !createValues.value['照片编号']) {
      const photo = listEntries('photo').items.find(
        (row) => String(row['登记编号'] ?? row.id) === String(createValues.value['照片索引'] ?? ''),
      )
      createValues.value['照片编号'] = String(photo?.['照片编号'] ?? '')
    }
    const result = await createEntry(key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
    if (relatedBundle.value) await reloadRelated(relatedBundle.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  const inputs = meta.actionForms?.[action]
  if (inputs?.length) {
    actionValues.value = Object.fromEntries(inputs.map((input) => [input.field, '']))
    pendingAction.value = { action, row, inputs }
    return
  }
  await performAction(meta.key, Number(row.id), action, {})
}

async function submitAction() {
  if (!pendingAction.value) return
  await performAction(
    pendingAction.value.module ?? meta.key,
    Number(pendingAction.value.row.id),
    pendingAction.value.action,
    actionValues.value,
  )
}

async function performAction(key: string, id: number, action: string, values: Record<string, string>) {
  acting.value = true
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    const result = await applyAction(key, id, action, values)
    if (!result.ok) throw new Error(result.message)
    pendingAction.value = null
    actionMessage.value = result.message
    await reload()
    if (relatedBundle.value) await reloadRelated(relatedBundle.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  } finally {
    acting.value = false
  }
}

async function openRelated(row: EntryRow) {
  relatedBundle.value = row
  const relation = relatedRelation.value
  createValues.value = relation
    ? { ...createValues.value, [relation.childField]: String(row[relation.parentField] ?? '') }
    : createValues.value
  await reloadRelated(row)
}

async function reloadRelated(row: EntryRow) {
  const relation = relatedRelation.value
  if (!relation) return
  const payload = await listRelated(meta.key, Number(row.id), 0)
  relatedRows.value = payload.items
}

async function runRelatedAction(action: string, item: EntryRow) {
  const relation = relatedRelation.value
  if (!relation) return
  const childMeta = moduleMeta(relation.module)
  const inputs = childMeta.actionForms?.[action]
  if (inputs?.length) {
    actionValues.value = Object.fromEntries(inputs.map((input) => [input.field, '']))
    pendingAction.value = { action, row: item, inputs, module: relation.module }
    return
  }
  await performAction(relation.module, Number(item.id), action, {})
}

async function signAll(row: EntryRow) {
  const relation = relatedRelation.value
  if (!relation) return
  for (const item of relatedRows.value) {
    if (String(item.status) === '已移除') continue
    await performAction(relation.module, Number(item.id), '签入来源', { '签入来源': '' })
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
