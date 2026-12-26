/**
 * Real verify deps assembled at the composition root for tests (WI-2026-0018 ①).
 * lib/verifier.js no longer imports project-store; verify() requires all five deps.
 * Production wires them in index.js; tests either pass this object or their own mocks.
 */
import { readProject, previewStart, previewStop, probeHealthUntil, PREVIEW_READY_TIMEOUT_MAX } from '../lib/project-store.js'

export const realVerifyDeps = { readProject, previewStart, previewStop, probeHealthUntil, PREVIEW_READY_TIMEOUT_MAX }
