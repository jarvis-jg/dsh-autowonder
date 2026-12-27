// WI-2026-0043 — defaultDeps.listWorkspaces must read the DSH 0.4.0 workspace storage v3
// shape (defaultEnvironmentId → registry.environments.mainDirectory) while keeping legacy
// fields as fallbacks, and dedupe by path across workspaces (v3 allows shared main dirs).
import test from 'node:test'
import assert from 'node:assert/strict'

import { defaultDeps } from '../lib/routes.js'

function stubCtx(registry) {
  return { get: (key) => (key === 'workspaceRegistry' ? registry : undefined) }
}

test('v3 shape: main directory resolved from the environments table', () => {
  const ctx = stubCtx({
    list: () => [{ id: 'ws1', title: '主工作区', defaultEnvironmentId: 'env1' }],
    environments: { mainDirectory: (id) => (id === 'env1' ? '/Volumes/dev/ai/dsh-workspace' : undefined) },
  })
  const out = defaultDeps(ctx).listWorkspaces()
  assert.deepEqual(out, [{ path: '/Volumes/dev/ai/dsh-workspace', title: '主工作区' }])
})

test('legacy shape: path/directory/cwd still honored as fallbacks', () => {
  const ctx = stubCtx({ list: () => [{ path: '/a', title: 'A' }, { directory: '/b', title: 'B' }, { cwd: '/c', title: 'C' }] })
  const out = defaultDeps(ctx).listWorkspaces()
  assert.deepEqual(out, [{ path: '/a', title: 'A' }, { path: '/b', title: 'B' }, { path: '/c', title: 'C' }])
})

test('several workspaces sharing one main directory dedupe to the first', () => {
  const ctx = stubCtx({
    list: () => [
      { id: 'ws1', title: '第一', defaultEnvironmentId: 'e1' },
      { id: 'ws2', title: '第二', defaultEnvironmentId: 'e2' },
      { path: '/a', title: '旧路径同目录' },
    ],
    environments: { mainDirectory: (id) => (id === 'e1' || id === 'e2' ? '/shared' : undefined) },
  })
  const out = defaultDeps(ctx).listWorkspaces()
  assert.deepEqual(out, [{ path: '/shared', title: '第一' }, { path: '/a', title: '旧路径同目录' }])
})

test('missing registry or junk entries degrade to an empty list without throwing', () => {
  assert.deepEqual(defaultDeps(stubCtx(undefined)).listWorkspaces(), [])
  assert.deepEqual(defaultDeps(stubCtx({ list: () => [null, {}, { title: '无路径' }] })).listWorkspaces(), [])
  assert.deepEqual(defaultDeps(undefined).listWorkspaces(), [])
})

test('v3 entry with unreachable environment falls back to nothing (filtered, no crash)', () => {
  const ctx = stubCtx({
    list: () => [{ id: 'ws1', title: 'X', defaultEnvironmentId: 'gone' }, { path: '/real', title: 'R' }],
    environments: { mainDirectory: () => undefined },
  })
  const out = defaultDeps(ctx).listWorkspaces()
  assert.deepEqual(out, [{ path: '/real', title: 'R' }])
})
