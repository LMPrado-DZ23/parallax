/** Reject stale asynchronous results after a project or mission selection changes. */
export function isCurrentMissionResponse(request: number, current: number, project: string, selected: string): boolean {
  return request === current && project === selected
}
