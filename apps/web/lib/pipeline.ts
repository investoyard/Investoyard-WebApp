import { API_BASE } from './api';
import type { PipelineList, PipelineSummary } from '@investoyard/shared-types';

/**
 * The IPO pipeline on the web. The vocabulary (statuses, groups, the "opened"
 * rule) lives in @investoyard/shared-types so mobile reads it the same way;
 * this file re-exports it and adds the browser fetchers.
 */
export { PIPELINE_STATUS, PIPELINE_GROUPS, PIPELINE_BOARDS, DOC_LABEL, pipelineStatus, pipelineOpened, pipelineGroupOf, pipelineDate } from '@investoyard/shared-types';
export type { PipelineStatus, PipelineDoc, PipelineRow, PipelineList, PipelineSummary } from '@investoyard/shared-types';

/** Browser fetch of the full list. Throws on failure, so a dead API is not shown as "no companies". */
export async function fetchPipeline(): Promise<PipelineList> {
  const res = await fetch(`${API_BASE}/ipo-pipeline`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchPipelineSummary(): Promise<PipelineSummary> {
  const res = await fetch(`${API_BASE}/ipo-pipeline/summary`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
