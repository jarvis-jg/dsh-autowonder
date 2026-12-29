#!/usr/bin/env node
/**
 * WI-2026-0109（0091 P-1 数据驱动 fixture）— classify 契约文档重渲染器。
 * 规则表（lib/test-classify.js 的 CLASSIFY_RULES / CLASSIFY_FALLBACK）增删改后必跑：
 *   npm run classify:contract
 * 落盘 docs/classify-contract.md；同步机检 test/classify-contract-sync.test.js 咬合
 * （手改契约文档、或改表不重渲染都会红）。本脚本是契约文档的唯一写入口。
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { renderClassifyContract } from '../lib/test-classify.js'

const bundleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const docsDir = join(bundleRoot, 'docs')
mkdirSync(docsDir, { recursive: true })
writeFileSync(join(docsDir, 'classify-contract.md'), renderClassifyContract())
console.log('docs/classify-contract.md 已重渲染（单一数据源：CLASSIFY_RULES / CLASSIFY_FALLBACK）')
