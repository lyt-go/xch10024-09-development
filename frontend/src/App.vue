<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">野簿 · 现场记录</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">现场人员用手机离线记录点位观察和位置，回到网络后仍可核对本机留存的日志。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { MODULES } from '@/data/modules'

const navItems = [{ label: "运营概览", path: "/" }].concat(
  MODULES.filter((item) => !item.hidden).map((item) => ({ label: item.name, path: `/${item.key}` })),
)
</script>
