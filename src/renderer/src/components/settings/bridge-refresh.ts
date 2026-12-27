/** Apply successful independent gateway responses without erasing previously loaded data. */
export function applyBridgeRefresh<T>(result:PromiseSettledResult<T>, update:(value:T)=>void):boolean {
  if(result.status==='rejected') return false
  update(result.value)
  return true
}

/** Cached destination data may be displayed after failure, but cannot authorize actions. */
export function isVerifiedTargetSnapshot(result: PromiseSettledResult<unknown>): boolean {
  return result.status === 'fulfilled' && Array.isArray(result.value)
}

/** Only the newest refresh may update the UI, including its busy and error states. */
export function createBridgeRefreshGeneration() {
  let current=0
  return {
    start:()=>++current,
    isCurrent:(generation:number)=>generation===current,
    invalidate:()=>{current++},
  }
}

/** Subscribe only while a browser login is pending, and remove the listener on cleanup. */
export function refreshBridgeOnLoginReturn(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  pending: boolean,
  refresh: () => void,
) {
  if (!pending) return
  const onFocus = () => refresh()
  target.addEventListener('focus', onFocus)
  return () => target.removeEventListener('focus', onFocus)
}
